export const FLUID_VERT = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;

uniform vec2 uTexelSize;

void main() {
  vUv = uv;
  vL = uv - vec2(uTexelSize.x, 0.0);
  vR = uv + vec2(uTexelSize.x, 0.0);
  vT = uv + vec2(0.0, uTexelSize.y);
  vB = uv - vec2(0.0, uTexelSize.y);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

export const CLEAR_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
uniform sampler2D uTexture;
uniform float uValue;

void main() {
  gl_FragColor = uValue * texture2D(uTexture, vUv);
}
`

const WORD_SAMPLE_GLSL = /* glsl */ `
uniform sampler2D uWordTex;
uniform float uWordWidth;
uniform float uWordHeight;
uniform vec2 uPivot;
uniform float uAngle;

float sampleWordAt(vec2 p) {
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
`

const SAAB_SAMPLE_GLSL = /* glsl */ `
uniform sampler2D uSaabTex;
uniform vec2 uSaabCenter;
uniform float uSaabWidth;
uniform float uSaabHeight;

float sampleSaabAt(vec2 p) {
  vec2 bl = uSaabCenter - vec2(uSaabWidth, uSaabHeight) * 0.5;
  vec2 uv = (p - bl) / vec2(uSaabWidth, uSaabHeight);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 0.0;
  }
  return texture2D(uSaabTex, uv).a;
}
`

export const SPLAT_DYE_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uTarget;
uniform float uTime;
uniform float uDt;
uniform float uInkEmit;
uniform float uScrollBoost;

${WORD_SAMPLE_GLSL}

void main() {
  float existing = texture2D(uTarget, vUv).r;
  vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 1.0) * 4.0);

  if (p.y > 0.0 || uInkEmit <= 0.005) {
    gl_FragColor = vec4(existing, 0.0, 0.0, 1.0);
    return;
  }

  float glyph = sampleWordAt(p);
  float depthFade = smoothstep(-0.18, -0.002, p.y);
  float strand = 0.58 + 0.42 * sin(p.x * 115.0 + uTime * 2.8) * cos(p.y * 145.0 - uTime * 2.1);

  float rate = uDt * (4.2 + uScrollBoost * 5.0) * uInkEmit;
  float added = glyph * depthFade * strand * rate;
  float nextDye = clamp(existing + added, 0.0, 2.2);

  gl_FragColor = vec4(nextDye, 0.0, 0.0, 1.0);
}
`

export const SPLAT_VEL_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uTarget;
uniform sampler2D uDye;
uniform float uTime;
uniform float uDt;
uniform float uInkEmit;
uniform float uScrollBoost;
uniform vec2 uPointerTank;
uniform vec2 uPointerVel;

${WORD_SAMPLE_GLSL}
${SAAB_SAMPLE_GLSL}

void main() {
  vec2 vel = texture2D(uTarget, vUv).xy;
  vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 1.0) * 4.0);

  if (p.y <= 0.0 && uInkEmit > 0.005) {
    float glyph = sampleWordAt(p);
    float depthFade = smoothstep(-0.18, -0.002, p.y);
    float mask = glyph * depthFade * uInkEmit;

    float jetDown = -(0.38 + uScrollBoost * 0.55);
    float shearX = sin(p.x * 88.0 + uTime * 4.1) * 0.16;
    vel += vec2(shearX, jetDown) * mask * uDt * 3.5;
  }

  // Real physical fluid splash-back when falling Navier-Stokes ink hits SAAB's upper rim
  float rimY = smoothstep(uSaabCenter.y + uSaabHeight * 0.12, uSaabCenter.y + uSaabHeight * 0.34, p.y)
             * (1.0 - smoothstep(uSaabCenter.y + uSaabHeight * 0.36, uSaabCenter.y + uSaabHeight * 0.56, p.y));
  if (rimY > 0.01) {
    float dye = texture2D(uDye, vUv).r;
    float saabHit = smoothstep(0.25, 0.65, sampleSaabAt(p));
    float bounce = smoothstep(0.06, 0.25, dye) * saabHit * rimY;
    vel += vec2(sin(p.x * 72.0 + uTime * 2.0) * 0.24, 0.16) * bounce * uDt * 2.4;
  }

  vec2 dPtr = p - uPointerTank;
  float ptrDist2 = dot(dPtr, dPtr);
  float ptrInfluence = exp(-ptrDist2 * 28.0);
  vel += uPointerVel * ptrInfluence * 0.42;

  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`

export const BUOYANCY_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uVelocity;
uniform sampler2D uDye;
uniform float uTime;
uniform float uDt;
uniform float uGravity;

void main() {
  vec2 vel = texture2D(uVelocity, vUv).xy;
  float dye = texture2D(uDye, vUv).r;
  vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 1.0) * 4.0);

  // Heavy ink sinks under gravity with gentle lateral meander (exact e6701ae physics)
  float sway = sin(vUv.y * 22.0 + uTime * 1.4) * 0.045;
  vel.y -= dye * uGravity * uDt;
  vel.x += dye * sway * uDt;

  // Whisper-soft centering drift only below y = -1.8 so falling ink hits center of SAAB (x = 0.0)
  float deepDrift = 1.0 - smoothstep(-2.8, -1.8, p.y);
  vel.x += (0.0 - p.x) * dye * deepDrift * 0.18 * uDt;

  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`

export const CURL_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;

uniform sampler2D uVelocity;

void main() {
  float L = texture2D(uVelocity, vL).y;
  float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x;
  float B = texture2D(uVelocity, vB).x;

  float vorticity = 0.5 * ((R - L) - (T - B));
  gl_FragColor = vec4(vorticity, 0.0, 0.0, 1.0);
}
`

export const VORTICITY_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;

uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float uCurlStrength;
uniform float uDt;

void main() {
  float L = texture2D(uCurl, vL).x;
  float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x;
  float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= uCurlStrength * C;
  force.y *= -1.0;

  vec2 vel = texture2D(uVelocity, vUv).xy;
  vel += force * uDt;
  vel = clamp(vel, vec2(-3.5), vec2(3.5));

  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`

export const DIVERGENCE_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;

uniform sampler2D uVelocity;

void main() {
  float L = texture2D(uVelocity, vL).x;
  float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y;
  float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;

  if (vL.x < 0.0) L = -C.x;
  if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y;
  if (vB.y < 0.0) B = -C.y;

  float div = 0.5 * (R - L + T - B);
  gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
}
`

export const PRESSURE_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;

uniform sampler2D uPressure;
uniform sampler2D uDivergence;

void main() {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  float div = texture2D(uDivergence, vUv).x;

  float pressure = (L + R + B + T - div) * 0.25;
  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`

export const GRADIENT_SUBTRACT_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;

uniform sampler2D uPressure;
uniform sampler2D uVelocity;

void main() {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;

  vec2 vel = texture2D(uVelocity, vUv).xy;
  vel -= 0.5 * vec2(R - L, T - B);

  gl_FragColor = vec4(vel, 0.0, 1.0);
}
`

export const ADVECT_VEL_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uVelocity;
uniform float uDt;
uniform float uDissipation;

void main() {
  vec2 v = texture2D(uVelocity, vUv).xy;
  vec2 uvVel = vec2(v.x * 0.5, v.y * 0.25);
  vec2 backUv = clamp(vUv - uDt * uvVel, vec2(0.001), vec2(0.999));

  vec2 result = texture2D(uVelocity, backUv).xy * uDissipation;
  gl_FragColor = vec4(result, 0.0, 1.0);
}
`

export const ADVECT_DYE_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform sampler2D uSaabFill;
uniform vec2 uTexelSize;
uniform float uDt;
uniform float uDissipation;

${SAAB_SAMPLE_GLSL}

void main() {
  vec2 v0 = texture2D(uVelocity, vUv).xy;
  vec2 uvVel0 = vec2(v0.x * 0.5, v0.y * 0.25);
  vec2 midUv = clamp(vUv - 0.5 * uDt * uvVel0, vec2(0.001), vec2(0.999));

  vec2 v1 = texture2D(uVelocity, midUv).xy;
  vec2 uvVel1 = vec2(v1.x * 0.5, v1.y * 0.25);
  vec2 backUv = clamp(vUv - uDt * uvVel1, vec2(0.001), vec2(0.999));

  float dye = texture2D(uSource, backUv).r;
  float dL = texture2D(uSource, backUv - vec2(uTexelSize.x, 0.0)).r;
  float dR = texture2D(uSource, backUv + vec2(uTexelSize.x, 0.0)).r;
  float dT = texture2D(uSource, backUv + vec2(0.0, uTexelSize.y)).r;
  float dB = texture2D(uSource, backUv - vec2(0.0, uTexelSize.y)).r;
  float avg = 0.25 * (dL + dR + dT + dB);

  dye = clamp(dye + (dye - avg) * 0.12, 0.0, 2.2) * uDissipation;

  // Drain free smoke when absorbed inside filled SAAB strokes or past SAAB's bottom footer margin
  vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 1.0) * 4.0);
  float saabMask = sampleSaabAt(p);
  float fillVal = texture2D(uSaabFill, vUv).r;
  float insideAbsorb = step(0.35, saabMask) * smoothstep(0.05, 0.28, fillVal);
  float belowAbsorb = 1.0 - smoothstep(-3.36, -3.18, p.y);
  float absorb = max(insideAbsorb, belowAbsorb);
  dye *= (1.0 - absorb * 0.28);

  gl_FragColor = vec4(dye, 0.0, 0.0, 1.0);
}
`

export const SAAB_FILL_FRAG = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D uPrevFill;
uniform sampler2D uDye;
uniform vec2 uTexelSize;
uniform float uDt;
uniform float uTime;
uniform float uInkEmit;

${SAAB_SAMPLE_GLSL}

void main() {
  float prevFill = texture2D(uPrevFill, vUv).r;

  if (uInkEmit < 0.01) {
    gl_FragColor = vec4(prevFill * 0.82, 0.0, 0.0, 1.0);
    return;
  }

  vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 1.0) * 4.0);
  float glyph = sampleSaabAt(p);

  if (glyph < 0.32) {
    gl_FragColor = vec4(prevFill * 0.86, 0.0, 0.0, 1.0);
    return;
  }

  // 1. Direct real ink catch when falling Navier-Stokes plume touches SAAB
  float dye = texture2D(uDye, vUv).r;
  float dyeAbove = texture2D(uDye, clamp(vUv + vec2(0.0, uTexelSize.y * 6.0), vec2(0.001), vec2(0.999))).r;
  float hit = max(dye, dyeAbove * 0.88);
  float caught = smoothstep(0.04, 0.22, hit) * uDt * 5.2;

  // 2. Organic top-down capillary liquid flow strictly inside letter strokes
  float fUp1 = texture2D(uPrevFill, clamp(vUv + vec2(0.0, uTexelSize.y * 2.0), vec2(0.001), vec2(0.999))).r;
  float fUp2 = texture2D(uPrevFill, clamp(vUv + vec2(0.0, uTexelSize.y * 4.5), vec2(0.001), vec2(0.999))).r;
  float fUL = texture2D(uPrevFill, clamp(vUv + vec2(-uTexelSize.x * 2.0, uTexelSize.y * 2.0), vec2(0.001), vec2(0.999))).r;
  float fUR = texture2D(uPrevFill, clamp(vUv + vec2(uTexelSize.x * 2.0, uTexelSize.y * 2.0), vec2(0.001), vec2(0.999))).r;
  float fSideL = texture2D(uPrevFill, clamp(vUv + vec2(-uTexelSize.x * 2.5, 0.0), vec2(0.001), vec2(0.999))).r;
  float fSideR = texture2D(uPrevFill, clamp(vUv + vec2(uTexelSize.x * 2.5, 0.0), vec2(0.001), vec2(0.999))).r;

  float flowMod = 0.42 + 0.58 * sin(p.x * 34.0 + p.y * 18.0) * cos(p.x * 58.0 - uTime * 1.2);
  float downSource = max(max(fUp1, fUp2 * 0.95), max(fUL, fUR) * 0.92);
  float sideSource = max(fSideL, fSideR) * 0.72;
  float capillary = max(downSource, sideSource) * flowMod * uDt * 4.4;

  // 3. Top-rim dual-span transfer across letter gaps (upper half of SAAB)
  float rimTransfer = 0.0;
  if (p.y > uSaabCenter.y) {
    float gapL1 = texture2D(uPrevFill, clamp(vUv + vec2(-0.055, 0.0), vec2(0.001), vec2(0.999))).r;
    float gapR1 = texture2D(uPrevFill, clamp(vUv + vec2(0.055, 0.0), vec2(0.001), vec2(0.999))).r;
    float gapL2 = texture2D(uPrevFill, clamp(vUv + vec2(-0.095, 0.0), vec2(0.001), vec2(0.999))).r;
    float gapR2 = texture2D(uPrevFill, clamp(vUv + vec2(0.095, 0.0), vec2(0.001), vec2(0.999))).r;
    float rimDye = texture2D(uDye, clamp(vUv + vec2(0.0, uTexelSize.y * 14.0), vec2(0.001), vec2(0.999))).r;
    float spread = max(max(gapL1, gapR1) * 0.94, max(gapL2, gapR2) * 0.88);
    float rimHit = max(spread, smoothstep(0.05, 0.25, rimDye));
    rimTransfer = smoothstep(0.16, 0.60, rimHit) * uDt * 2.5;
  }

  float nextFill = clamp(max(prevFill, max(prevFill + caught, prevFill + capillary + rimTransfer)), 0.0, 1.5);
  if (nextFill > 0.02) {
    nextFill = clamp(nextFill + smoothstep(0.02, 0.45, nextFill) * uDt * 0.85, 0.0, 1.5);
  }

  gl_FragColor = vec4(nextFill, 0.0, 0.0, 1.0);
}
`
