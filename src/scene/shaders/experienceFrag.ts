import { NOISE_GLSL } from './noiseGlsl.ts'

export const EXPERIENCE_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uWordTex;
uniform sampler2D uSaabTex;
uniform sampler2D uSaabFillTex;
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

uniform float uSaabWidth;
uniform float uSaabHeight;
uniform vec2 uSaabCenter;

${NOISE_GLSL}

const vec3 KEY_LIGHT = normalize(vec3(-0.6, 0.72, 0.65));

// Safe inverted smoothstep (requires lo < hi) for HLSL/ANGLE compatibility
float invSmooth(float lo, float hi, float x) {
  return 1.0 - smoothstep(lo, hi, x);
}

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

float sampleSaabMask(vec2 p) {
  vec2 bl = uSaabCenter - vec2(uSaabWidth, uSaabHeight) * 0.5;
  vec2 uv = (p - bl) / vec2(uSaabWidth, uSaabHeight);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 0.0;
  }
  return texture2D(uSaabTex, uv).a;
}

float sampleDyeClamped(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 0.0;
  }
  return texture2D(uDyeTex, uv).r;
}

float sampleFillClamped(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 0.0;
  }
  return texture2D(uSaabFillTex, uv).r;
}

void main() {
  float tx = (vUv.x - 0.5) * uVisSize.x;
  float ty = (vUv.y - uBaseWaterline) * uVisSize.y - uPanY;

  // Live wet waterline meniscus driven by fluid velocity right at ty = 0.0
  float meniscusY = 0.0;
  if (abs(ty) < 0.025 && uInkEmit > 0.005) {
    vec2 surfVel = texture2D(uVelTex, vec2(clamp(tx * 0.5 + 0.5, 0.001, 0.999), 0.996)).xy;
    meniscusY = clamp(surfVel.y * 0.010, -0.0055, 0.0055) * uInkEmit;
  }

  // =========================================================================
  // ABOVE WATERLINE (ty > meniscusY): PURE #FFFFFF + RAZOR-SHARP 3D MEMON
  // =========================================================================
  if (ty > meniscusY) {
    vec2 frontP = vec2(tx, ty) - uParallax * vec2(0.012, 0.008);
    float mask = sampleWordMask(frontP);
    float aa = max(fwidth(mask) * 0.85, 0.028);
    float frontAlpha = smoothstep(0.5 - aa, 0.5 + aa, mask);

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
  // BELOW WATERLINE: CONTINUOUS GRAINY TANK + DARKROOM OPTICS + SAAB
  // =========================================================================
  vec2 tankP = vec2(tx, ty);
  vec2 dyeUv = vec2(tx * 0.5 + 0.5, ty * 0.25 + 1.0) + uParallax * vec2(0.005, 0.0025);

  vec2 lightOrigin = vec2(-0.26, -0.35 - uPanY * 0.65);
  float lightDist = length((tankP - lightOrigin) * vec2(0.62, 0.72));

  vec3 paperBright = vec3(0.922, 0.921, 0.914);
  vec3 paperMid = vec3(0.842, 0.842, 0.836);
  vec3 paperEdge = vec3(0.758, 0.758, 0.752);

  vec3 tankBg = mix(paperBright, paperMid, smoothstep(0.0, 0.75, lightDist));
  tankBg = mix(tankBg, paperEdge, smoothstep(0.65, 1.45, lightDist));

  float vig = smoothstep(0.30, 0.96, abs(vUv.x - 0.5) * 1.15) + invSmooth(0.0, 0.32, vUv.y) * 0.28;
  tankBg *= 1.0 - clamp(vig * 0.085, 0.0, 0.12);

  float mottle = (valueNoise2(tankP * 14.0) - 0.5) * 0.032
               + (valueNoise2(tankP * 38.0 + vec2(7.3, 2.9)) - 0.5) * 0.026;
  float fineGrain = filmGrain(gl_FragCoord.xy, uTime * 0.015) * 0.068;
  tankBg += mottle + fineGrain;

  // 1. Submerged MEMON strokes visibly bent by live Navier-Stokes fluid velocity
  float submergedInk = 0.0;
  if (ty > -0.26 && uInkEmit > 0.005) {
    vec2 vel = (dyeUv.x >= 0.0 && dyeUv.x <= 1.0 && dyeUv.y >= 0.0 && dyeUv.y <= 1.0)
      ? texture2D(uVelTex, dyeUv).xy
      : vec2(0.0);
    vec2 meltedP = tankP - uParallax * vec2(0.012, 0.008) - vel * 0.034;
    float subMask = sampleWordMask(meltedP);
    float subFade = invSmooth(0.08, 0.24, -ty);
    submergedInk = smoothstep(0.28, 0.68, subMask) * subFade * 1.45;
  }

  // 2. 3D Depth Back-Wall Cast Shadow behind the falling Navier-Stokes ink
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

  // 3. High-Res Fluid Dye + Darkroom Macro-Photography Ink Optics
  float dC = sampleDyeClamped(dyeUv);
  vec2 stepUv = vec2(1.0 / 768.0, 1.0 / 1536.0) * 1.5;
  float dL = sampleDyeClamped(dyeUv - vec2(stepUv.x, 0.0));
  float dR = sampleDyeClamped(dyeUv + vec2(stepUv.x, 0.0));
  float dU = sampleDyeClamped(dyeUv + vec2(0.0, stepUv.y));
  float dD = sampleDyeClamped(dyeUv - vec2(0.0, stepUv.y));

  vec3 normal3D = normalize(vec3((dL - dR) * 14.0, (dD - dU) * 14.0, 1.0));
  float ndl = max(dot(normal3D, KEY_LIGHT), 0.0);
  float gradMag = clamp(length(vec2(dL - dR, dD - dU)) * 4.5, 0.0, 1.0);

  float totalDye = clamp(max(submergedInk, dC), 0.0, 2.2);
  float foldOptical = totalDye * 6.5 + gradMag * smoothstep(0.03, 0.35, totalDye) * 1.15;
  float transmittance = exp(-foldOptical);

  vec3 veilCharcoal = vec3(0.085, 0.080, 0.076);
  vec3 coreObsidian = vec3(0.008, 0.008, 0.010);
  vec3 inkBase = mix(veilCharcoal, coreObsidian, smoothstep(0.08, 0.65, totalDye));
  vec3 sculptedInk = inkBase + vec3(0.082) * ndl * gradMag * smoothstep(0.05, 0.55, totalDye);

  vec3 finalColor = mix(sculptedInk, tankBg, transmittance);
  finalColor += fineGrain * mix(0.14, 0.42, transmittance);

  // =========================================================================
  // 4. CLEAN INK-ONLY SAAB WITH 3D WET-LACQUER LIQUID MENISCUS SHADING
  // =========================================================================
  float saabZoneTop = uSaabCenter.y + uSaabHeight * 0.85;
  float saabZoneBot = uSaabCenter.y - uSaabHeight * 0.85;

  if (ty < saabZoneTop && ty > saabZoneBot) {
    vec2 saabP = tankP - uParallax * vec2(0.010, 0.006);
    vec2 saabUv = vec2(saabP.x * 0.5 + 0.5, saabP.y * 0.25 + 1.0);

    // 4a. 3D Back-Wall Cast Shadow ONLY where SAAB has physically caught ink
    vec2 shP = saabP + vec2(-0.014, 0.012);
    vec2 shUv = vec2(shP.x * 0.5 + 0.5, shP.y * 0.25 + 1.0);
    float shGlyph = smoothstep(0.40, 0.60, sampleSaabMask(shP));
    float shFill = smoothstep(0.06, 0.36, sampleFillClamped(shUv));
    finalColor *= 1.0 - (shGlyph * shFill) * 0.095;

    // 4b. SAAB revealed EXCLUSIVELY by physical liquid ink captured inside uSaabFillTex
    float sMask = sampleSaabMask(saabP);
    float saabAlpha = smoothstep(0.42, 0.58, sMask);
    float fillVal = sampleFillClamped(saabUv);
    float liquidMask = smoothstep(0.06, 0.36, fillVal);
    float revealedInk = saabAlpha * liquidMask;

    if (revealedInk > 0.002) {
      float gEps = 0.005;
      float sL = sampleSaabMask(saabP - vec2(gEps, 0.0));
      float sR = sampleSaabMask(saabP + vec2(gEps, 0.0));
      float sD = sampleSaabMask(saabP - vec2(0.0, gEps));
      float sU = sampleSaabMask(saabP + vec2(0.0, gEps));
      vec3 glyphN = normalize(vec3((sL - sR) * 3.0, (sD - sU) * 3.0, 0.6));

      float fL = sampleFillClamped(saabUv - vec2(stepUv.x * 1.8, 0.0));
      float fR = sampleFillClamped(saabUv + vec2(stepUv.x * 1.8, 0.0));
      float fD = sampleFillClamped(saabUv - vec2(0.0, stepUv.y * 1.8));
      float fU = sampleFillClamped(saabUv + vec2(0.0, stepUv.y * 1.8));
      vec3 liquidN = normalize(vec3((fL - fR) * 6.0, (fD - fU) * 6.0, 0.45));

      vec3 wetN = normalize(mix(glyphN, liquidN, 0.62));
      float bevelSpec = pow(max(dot(wetN, KEY_LIGHT), 0.0), 12.0) * 0.28;
      float meniscusGloss = exp(-pow((fillVal - 0.22) * 7.5, 2.0)) * 0.24;
      float internalSheen = clamp(dC * 0.05, 0.0, 0.06) * max(dot(wetN, KEY_LIGHT), 0.0);

      vec3 wetInk = vec3(0.008, 0.008, 0.011) + vec3(bevelSpec + meniscusGloss + internalSheen);
      finalColor = mix(finalColor, wetInk, revealedInk);
    }
  }

  // Delicate wet capillary waterline meniscus
  float horizonLine = exp((ty - meniscusY) * 260.0) * 0.065;
  finalColor -= vec3(horizonLine);

  gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), 1.0);
}
`
