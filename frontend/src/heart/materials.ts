import * as THREE from 'three';
import { DEFORM_GLSL } from './deform';

/** Uniforms shared by every heart material; updated once per frame from the heartbeat engine. */
export const shared = {
  uVent: { value: 0 },
  uAtr: { value: 0 },
  uPulse: { value: 0 },
  uTime: { value: 0 },
  uDark: { value: 0 },
  uAccent: { value: 0 },
};

/** Matcap textures from the assets manifest (optional; shaders fall back to procedural lighting). */
export const matcaps = {
  tissue: { value: null as THREE.Texture | null },
  artery: { value: null as THREE.Texture | null },
  vein: { value: null as THREE.Texture | null },
  plaque: { value: null as THREE.Texture | null },
  amount: { value: 0 },
};

const MATCAP = /* glsl */ `
uniform sampler2D uMatcap; uniform float uMatcapAmt;
vec3 applyMatcap(vec3 col, vec3 N) {
  if (uMatcapAmt <= 0.0) return col;
  vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  vec3 m = texture2D(uMatcap, vn.xy * 0.48 + 0.5).rgb;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 shaded = m * (0.55 + 0.9 * lum);
  return mix(col, shaded, uMatcapAmt * 0.5);
}
`;

export const C = {
  tissue: new THREE.Color('#D3746C'),
  tissueDeep: new THREE.Color('#6A2630'),
  rim: new THREE.Color('#BDE8DA'),
  aqua: new THREE.Color('#FBE3DF'), // highlight glow (v2: warm white-blush)
  coral: new THREE.Color('#ED625C'),
  oxy: new THREE.Color('#D95860'),
  venous: new THREE.Color('#568FC7'),
  arteryWall: new THREE.Color('#CD6E66'),
  veinWall: new THREE.Color('#6F92C6'),
  leaflet: new THREE.Color('#F2E4DC'),
  plaque: new THREE.Color('#F0D79A'),
  mint: new THREE.Color('#F5D9D6'),
};

const LIGHTING = /* glsl */ `
vec3 heartLight(vec3 N, vec3 V, vec3 base, vec3 deep, float gloss) {
  vec3 L1 = normalize(vec3(-0.55, 0.75, 0.7));
  vec3 L2 = normalize(vec3(0.85, 0.05, 0.4));
  float wrap = clamp((dot(N, L1) + 0.55) / 1.55, 0.0, 1.0);
  float fill = clamp((dot(N, L2) + 0.3) / 1.3, 0.0, 1.0);
  vec3 col = mix(deep, base, clamp(wrap * 0.82 + fill * 0.22, 0.0, 1.0));
  vec3 H = normalize(L1 + V);
  col += vec3(1.0, 0.94, 0.9) * pow(max(dot(N, H), 0.0), 40.0) * gloss;
  return col;
}
`;

const TAIL = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

export function makeShellMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      ...shared,
      uOpacity: { value: 1 },
      uHighlight: { value: -1 },
      uHlAmount: { value: 0 },
      uHlColor: { value: C.aqua.clone() },
      uBase: { value: C.tissue },
      uDeep: { value: C.tissueDeep },
      uRim: { value: C.rim },
      uMatcap: matcaps.tissue,
      uMatcapAmt: matcaps.amount,
    },
    vertexShader: /* glsl */ `
      ${DEFORM_GLSL}
      attribute float region;
      attribute float ao;
      varying vec3 vN; varying vec3 vW; varying vec3 vObj; varying float vRegion; varying float vAo;
      void main() {
        vec3 p = heartDeform(position);
        vObj = position; vRegion = region; vAo = ao;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase; uniform vec3 uDeep; uniform vec3 uRim; uniform vec3 uHlColor;
      uniform float uOpacity; uniform float uHighlight; uniform float uHlAmount;
      uniform float uPulse; uniform float uVent; uniform float uDark; uniform float uAccent;
      varying vec3 vN; varying vec3 vW; varying vec3 vObj; varying float vRegion; varying float vAo;
      ${LIGHTING}
      ${MATCAP}
      void main() {
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vW);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 2.3);
        vec3 col = applyMatcap(heartLight(N, V, uBase, uDeep, 0.2), N);
        // Soft subsurface glow at grazing angles.
        col += vec3(0.98, 0.5, 0.45) * fres * 0.22;
        // Muscle-fibre striation (very subtle, follows a helical direction).
        float fib = sin(dot(vObj, vec3(26.0, 11.0, 19.0)) + sin(vObj.y * 9.0) * 2.2) * 0.5 + 0.5;
        col *= 0.95 + 0.05 * fib;
        // Baked occlusion deepens grooves (coronary sulci, chamber junctions).
        col *= mix(0.55, 1.0, vAo);
        // Cool rim light from the medical stage.
        col += uRim * fres * (0.22 + 0.28 * uDark);
        // Material response to contraction and the R-wave light pulse.
        col *= 1.0 - 0.06 * uVent;
        col += vec3(0.93, 0.38, 0.36) * uPulse * 0.05;
        col = mix(col, vec3(0.93, 0.38, 0.36), uAccent * fres * 0.45);
        float hl = uHighlight >= 0.0 ? 1.0 - smoothstep(0.3, 0.7, abs(vRegion - uHighlight)) : 0.0;
        col = mix(col, uHlColor, hl * uHlAmount * (0.32 + 0.5 * fres));
        float a = uOpacity + (1.0 - uOpacity) * fres * 0.6;
        a = max(a, hl * uHlAmount * 0.35 * (1.0 - uOpacity));
        gl_FragColor = vec4(col, a);
        ${TAIL}
      }`,
  });
}

export function makeVesselMaterial(wall: THREE.Color, blood: THREE.Color, matcap: { value: THREE.Texture | null } | null = matcaps.artery) {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      ...shared,
      uOpacity: { value: 1 },
      uGlow: { value: 0 },
      uGlowColor: { value: C.aqua.clone() },
      uWall: { value: wall },
      uBlood: { value: blood },
      uMatcap: matcap ?? { value: null },
      uMatcapAmt: matcap ? matcaps.amount : { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${DEFORM_GLSL}
      attribute float aFade;
      varying vec3 vN; varying vec3 vW; varying float vFade;
      void main() {
        vec3 p = heartDeform(position);
        vFade = aFade;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uWall; uniform vec3 uBlood; uniform vec3 uGlowColor;
      uniform float uOpacity; uniform float uGlow; uniform float uPulse; uniform float uDark;
      varying vec3 vN; varying vec3 vW; varying float vFade;
      ${LIGHTING}
      ${MATCAP}
      void main() {
        vec3 N = normalize(vN);
        bool inner = !gl_FrontFacing;
        if (inner) N = -N;
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);
        vec3 base = mix(uWall, uBlood, 0.22);
        vec3 col = applyMatcap(heartLight(N, V, base, base * 0.36, 0.34), N);
        if (inner) col = uBlood * 0.55;
        col += vec3(0.74, 0.91, 0.85) * fres * (0.1 + 0.12 * uDark);
        col += uBlood * uPulse * 0.06;
        col = mix(col, uGlowColor, uGlow * (0.3 + 0.55 * fres));
        float a = (uOpacity + (1.0 - uOpacity) * fres * 0.5) * smoothstep(0.0, 1.0, vFade);
        gl_FragColor = vec4(col, a);
        ${TAIL}
      }`,
  });
}

export function makeCavityMaterial(blood: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...shared, uOpacity: { value: 0 }, uBlood: { value: blood }, uGlow: { value: 0 }, uGlowColor: { value: C.aqua.clone() } },
    vertexShader: /* glsl */ `
      ${DEFORM_GLSL}
      varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 p = heartDeform(position);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBlood; uniform vec3 uGlowColor; uniform float uOpacity; uniform float uGlow; uniform float uPulse;
      varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - abs(dot(N, V)), 1.6);
        vec3 col = uBlood * (0.55 + 0.6 * fres) + uBlood * uPulse * 0.15;
        col = mix(col, uGlowColor, uGlow * fres * 0.6);
        gl_FragColor = vec4(col, uOpacity * (0.28 + 0.72 * fres) * (1.0 + uGlow * 0.4));
        ${TAIL}
      }`,
  });
}

export function makeValveMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: { ...shared, uOpen: { value: 0 }, uOpacity: { value: 0 }, uGlow: { value: 0 }, uColor: { value: C.leaflet }, uGlowColor: { value: C.aqua.clone() } },
    vertexShader: /* glsl */ `
      ${DEFORM_GLSL}
      attribute vec3 aOpen;
      uniform float uOpen;
      varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 p = heartDeform(mix(position, aOpen, uOpen));
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform vec3 uGlowColor; uniform float uOpacity; uniform float uGlow;
      varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - abs(dot(N, V)), 1.5);
        vec3 col = uColor * (0.75 + 0.35 * fres);
        col = mix(col, uGlowColor, uGlow * 0.55);
        gl_FragColor = vec4(col, uOpacity * (0.55 + 0.45 * fres));
        ${TAIL}
      }`,
  });
}

/** Glowing conduction pathways with a travelling activation front (aT = 0..1 along path). */
export function makeConductionMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...shared, uHead: { value: -1 }, uOpacity: { value: 0 }, uColor: { value: C.mint }, uFront: { value: new THREE.Color('#FFF4D6') } },
    vertexShader: /* glsl */ `
      ${DEFORM_GLSL}
      attribute float aT;
      varying float vT;
      void main() {
        vT = aT;
        vec4 w = modelMatrix * vec4(heartDeform(position), 1.0);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uHead; uniform float uOpacity; uniform vec3 uColor; uniform vec3 uFront;
      varying float vT;
      void main() {
        float d = vT - uHead;
        float front = exp(-d * d / 0.006) ;
        float wake = uHead >= vT ? exp(-(uHead - vT) * 3.0) * 0.5 : 0.0;
        float k = 0.45 + front * 2.0 + wake * step(0.0, uHead);
        vec3 col = mix(uColor, uFront, clamp(front, 0.0, 1.0));
        gl_FragColor = vec4(col * k, uOpacity * clamp(k, 0.0, 1.0));
        ${TAIL}
      }`,
  });
}

export function makePlaqueMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { ...shared, uOpacity: { value: 0 }, uColor: { value: C.plaque } },
    vertexShader: /* glsl */ `
      ${DEFORM_GLSL}
      varying vec3 vN; varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(heartDeform(position), 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity;
      varying vec3 vN; varying vec3 vW;
      ${LIGHTING}
      void main() {
        vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vW);
        vec3 col = heartLight(N, V, uColor, uColor * 0.55, 0.15);
        gl_FragColor = vec4(col, uOpacity);
        ${TAIL}
      }`,
  });
}

/** Instanced blood particles: per-instance colour and alpha, soft round sprite-like falloff. */
export function makeParticleMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: { uOpacity: { value: 0 }, uDark: shared.uDark },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying vec3 vColor; varying float vAlpha; varying vec3 vN; varying vec3 vW;
      void main() {
        vColor = instanceColor; vAlpha = aAlpha;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; uniform float uDark;
      varying vec3 vColor; varying float vAlpha; varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        float c = clamp(abs(dot(normalize(vN), V)), 0.0, 1.0);
        vec3 col = vColor * (0.7 + 0.6 * c) + vec3(1.0) * pow(c, 6.0) * 0.25;
        gl_FragColor = vec4(col, uOpacity * vAlpha * (0.35 + 0.65 * c));
        #include <colorspace_fragment>
      }`,
  });
}
