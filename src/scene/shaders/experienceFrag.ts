import { NOISE_GLSL } from './noiseGlsl.ts'

export const EXPERIENCE_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uWordTex;
uniform sampler2D uDyeTex;
uniform sampler2D uVelTex;
uniform vec2 uResolution;
uniform vec2 uVisSize;
uniform float uTime;
uniform float uWordWidth;
uniform float uWordHeight;
uniform vec2 uPivot;
uniform float uAngle;
uniform float uPanY;
uniform float uBaseWaterline;
uniform vec2 uParallax;
uniform float uInkEmit;

${NOISE_GLSL}

const vec3 KEY_LIGHT = normalize(vec3(-0.6, 0.72, 0.65));

float sampleWordMask(vec2 p) {
  vec2 d = p - uPivot;
  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 local = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  vec2 uv = vec2(local.x / uWordWidth, local.y / uWordHeight);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 0.0;
  }
  return texture2D(uWordTex, uv).a;
}

float sampleDyeClamped(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 0.0;
  }
  return texture2D(uDyeTex, uv).r;
}

void main() {
  float tx = (vUv.x - 0.5) * uVisSize.x;
  float ty = (vUv.y - uBaseWaterline) * uVisSize.y - uPanY;

  // =========================================================================
  // ABOVE WATERLINE (ty > 0.0): PURE #FFFFFF + RAZOR-SHARP 3D TAMARI.
  // =========================================================================
  if (ty > 0.0) {
    vec2 frontP = vec2(tx, ty) - uParallax * vec2(0.012, 0.008);
    float mask = sampleWordMask(frontP);
    float aa = max(fwidth(mask) * 0.85, 0.028);
    float frontAlpha = smoothstep(0.5 - aa, 0.5 + aa, mask);

    // Subtle 3D architectural edge thickness revealed on pointer parallax
    vec2 backP = frontP - uParallax * vec2(0.020, 0.014);
    float backMask = sampleWordMask(backP);
    float backAlpha = smoothstep(0.42, 0.58, backMask) * 0.24;

    vec3 pureWhite = vec3(1.0);
    vec3 jetBlack = vec3(0.020, 0.020, 0.022);
    vec3 edgeShade = vec3(0.22, 0.22, 0.23);

    vec3 col = mix(pureWhite, edgeShade, backAlpha);
    col = mix(col, jetBlack, frontAlpha);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // =========================================================================
  // BELOW WATERLINE (ty <= 0.0): GRAINY SILVER TANK + 3D NAVIER-STOKES INK
  // =========================================================================
  vec2 tankP = vec2(tx, ty);
  vec2 dyeUv = vec2(tx * 0.5 + 0.5, ty * 0.25 + 1.0) + uParallax * vec2(0.005, 0.0025);

  // Poster-grade silver-halide grainy paper/liquid gradient
  vec2 lightOrigin = vec2(-0.26, -0.35 - uPanY * 0.65);
  float lightDist = length((tankP - lightOrigin) * vec2(0.62, 0.72));

  vec3 paperBright = vec3(0.922, 0.921, 0.914);
  vec3 paperMid = vec3(0.842, 0.842, 0.836);
  vec3 paperEdge = vec3(0.758, 0.758, 0.752);

  vec3 tankBg = mix(paperBright, paperMid, smoothstep(0.0, 0.75, lightDist));
  tankBg = mix(tankBg, paperEdge, smoothstep(0.65, 1.45, lightDist));

  // Subtle darkroom vignette along screen edges
  float vig = smoothstep(0.30, 0.96, abs(vUv.x - 0.5) * 1.15) + smoothstep(0.32, 0.0, vUv.y) * 0.28;
  tankBg *= 1.0 - clamp(vig * 0.085, 0.0, 0.12);

  // Tactile silver-halide darkroom grain matching the reference poster
  float mottle = (valueNoise2(tankP * 14.0) - 0.5) * 0.032
               + (valueNoise2(tankP * 38.0 + vec2(7.3, 2.9)) - 0.5) * 0.026;
  float fineGrain = filmGrain(gl_FragCoord.xy, uTime * 0.015) * 0.068;
  tankBg += mottle + fineGrain;

  // 1. Submerged TAMARI. strokes visibly bent by live Navier-Stokes fluid velocity
  float submergedInk = 0.0;
  if (ty > -0.26 && uInkEmit > 0.005) {
    vec2 vel = (dyeUv.x >= 0.0 && dyeUv.x <= 1.0 && dyeUv.y >= 0.0 && dyeUv.y <= 1.0)
      ? texture2D(uVelTex, dyeUv).xy
      : vec2(0.0);
    vec2 meltedP = tankP - uParallax * vec2(0.012, 0.008) - vel * 0.034;
    float subMask = sampleWordMask(meltedP);
    float subFade = 1.0 - smoothstep(0.08, 0.24, -ty);
    submergedInk = smoothstep(0.28, 0.68, subMask) * subFade * 1.45;
  }

  // 2. 3D Depth Back-Wall Cast Shadow behind the ink plume
  vec2 shadowUv = dyeUv + vec2(0.010, -0.006) - uParallax * vec2(0.016, 0.008);
  vec2 sOff = vec2(0.004, 0.002);
  float shadowSample = 0.2 * (
    sampleDyeClamped(shadowUv) +
    sampleDyeClamped(shadowUv + vec2(sOff.x, 0.0)) +
    sampleDyeClamped(shadowUv - vec2(sOff.x, 0.0)) +
    sampleDyeClamped(shadowUv + vec2(0.0, sOff.y)) +
    sampleDyeClamped(shadowUv - vec2(0.0, sOff.y))
  );
  float wallShadow = clamp(shadowSample * 0.16, 0.0, 0.11);
  tankBg *= 1.0 - wallShadow;

  // 3. High-Res Fluid Dye + 3D Density-Normal Lighting
  float dC = sampleDyeClamped(dyeUv);
  vec2 stepUv = vec2(1.0 / 768.0, 1.0 / 1536.0) * 1.5;
  float dL = sampleDyeClamped(dyeUv - vec2(stepUv.x, 0.0));
  float dR = sampleDyeClamped(dyeUv + vec2(stepUv.x, 0.0));
  float dU = sampleDyeClamped(dyeUv + vec2(0.0, stepUv.y));
  float dD = sampleDyeClamped(dyeUv - vec2(0.0, stepUv.y));

  vec3 normal3D = normalize(vec3((dL - dR) * 14.0, (dD - dU) * 14.0, 1.0));
  float ndl = max(dot(normal3D, KEY_LIGHT), 0.0);
  float gradMag = clamp(length(vec2(dL - dR, dD - dU)) * 4.5, 0.0, 1.0);

  // Beer-Lambert optical absorption: velvety obsidian core + translucent marbled veils
  float totalDye = clamp(max(submergedInk, dC), 0.0, 2.2);
  float transmittance = exp(-totalDye * 6.4);

  vec3 inkObsidian = vec3(0.012, 0.012, 0.014);
  vec3 sculptedInk = inkObsidian + vec3(0.078) * ndl * gradMag * smoothstep(0.05, 0.55, totalDye);

  vec3 finalColor = mix(sculptedInk, tankBg, transmittance);

  // Subtle darkroom film grain preserved lightly across translucent ink veils
  finalColor += fineGrain * mix(0.14, 0.42, transmittance);

  // Crisp hairline optical boundary at ty = 0.0
  float horizonLine = exp(ty * 240.0) * 0.055;
  finalColor -= vec3(horizonLine);

  gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), 1.0);
}
`
