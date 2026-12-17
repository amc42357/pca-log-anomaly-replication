// GPU materials. Everything that moves every frame (rain, LEDs, pulses, portal, floor, ceiling) is
// animated in the shaders from a single time uniform, so the CPU uploads nothing per frame.
import * as THREE from 'three';

export const time = { value: 0 };

/** smoothstep with either edge order: GLSL leaves smoothstep(a, b, x) undefined when a >= b. */
const SSTEP = 'float sstep(float a, float b, float x) { return a < b ? smoothstep(a, b, x) : 1.0 - smoothstep(b, a, x); }';


/** Shares the global clock with a material whose uniforms were cloned by UniformsUtils.merge. */
const withTime = (m) => { m.uniforms.uTime = time; return m; };

const FOG_V = '#include <fog_pars_vertex>';
const FOG_F = '#include <fog_pars_fragment>';

/** Glass-like PBR spheres (MeshPhysicalMaterial) with an emissive fresnel rim, pulsing alarms and focus.
 *  The physical model gives real reflections of the environment; the patch adds the data-driven glow. */
export function sphereMaterial() {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', metalness: 0.05, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.06,
    iridescence: 0.4, iridescenceIOR: 1.35, envMapIntensity: 1.3,
  });
  const uniforms = { uTime: time, uHover: { value: -1 }, uSelected: { value: -1 }, uDim: { value: 0 } };
  mat.uniforms = uniforms;   // same handle as the ShaderMaterials, so main.js can drive it the same way
  mat.customProgramCacheKey = () => 'holo-sphere';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aFlag; uniform float uTime, uHover, uSelected;
        varying float vFlag; varying float vFocus; varying float vId;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vId = float(gl_InstanceID); vFlag = aFlag;
        vFocus = (abs(vId - uSelected) < 0.5 ? 1.0 : 0.0) + (abs(vId - uHover) < 0.5 ? 0.6 : 0.0);
        float pulse = aFlag > 0.5 ? 1.0 + 0.2 * sin(uTime * 5.0 + vId * 1.7) : 1.0;
        transformed *= pulse * (1.0 + 0.35 * min(vFocus, 1.0));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uSelected, uDim; varying float vFlag; varying float vFocus; varying float vId;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float rimF = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.4);
        float beat = 1.0 + vFlag * 0.45 * (0.5 + 0.5 * sin(uTime * 5.0 + vId));
        totalEmissiveRadiance += vColor.rgb * (0.2 + rimF * 1.6) * beat + vec3(rimF * vFocus * 1.3);
        float dimF = (uSelected >= 0.0 && vFocus < 0.5) ? 1.0 - 0.82 * uDim : 1.0;
        reflectedLight.directDiffuse *= dimF; reflectedLight.indirectDiffuse *= dimF;
        reflectedLight.directSpecular *= dimF; reflectedLight.indirectSpecular *= dimF; totalEmissiveRadiance *= dimF;`);
  };
  return mat;
}

/** Procedural nebula on the inside of a sphere around the galaxy (fbm noise, two colour clouds). */
export function nebulaMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: time },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`${SSTEP}

      uniform float uTime; varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
      void main() {
        vec3 d = normalize(vDir);
        float n1 = fbm(d * 2.4 + vec3(0.0, uTime * 0.004, 0.0));
        float n2 = fbm(d * 4.8 + vec3(7.3, 1.1, uTime * 0.006));
        float band = sstep(0.55, 0.0, abs(d.y + 0.15 * sin(d.x * 3.0)));
        vec3 col = vec3(0.01, 0.015, 0.035);
        col += vec3(0.05, 0.22, 0.42) * pow(n1, 2.6) * (0.6 + band);
        col += vec3(0.42, 0.08, 0.38) * pow(n2, 3.4) * band * 0.9;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/** Stars with per-star size, colour temperature and twinkle. */
export function starMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time },
    vertexShader: /* glsl */`
      attribute vec2 aStar;   // x: size, y: temperature / phase
      uniform float uTime; varying vec3 vC; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aStar.x * (0.85 + 0.15 * sin(uTime * (1.0 + aStar.y * 3.0) + aStar.y * 40.0));
        vC = mix(vec3(1.0, 0.75, 0.55), vec3(0.65, 0.8, 1.0), aStar.y);
        vA = 0.6 + 0.4 * aStar.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`${SSTEP}

      varying vec3 vC; varying float vA;
      void main() { vec2 c = gl_PointCoord - 0.5; float d = length(c);
        float core = sstep(0.5, 0.0, d); float glow = exp(-d * 9.0);
        gl_FragColor = vec4(vC * (core * 0.6 + glow), (core + glow) * vA); }`,
  });
}

/** Soft volumetric beam under a ceiling light: additive vertical gradient with soft edges. */
export function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uOpacity: { value: 0.07 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec4 p = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      gl_Position = projectionMatrix * modelViewMatrix * p; }`,
    fragmentShader: /* glsl */`${SSTEP}

      uniform float uOpacity; varying vec2 vUv;
      void main() { float edge = sstep(0.0, 0.35, vUv.x) * sstep(1.0, 0.65, vUv.x);
        float a = pow(max(vUv.y, 0.0), 1.6) * edge * uOpacity; gl_FragColor = vec4(vec3(0.75, 0.9, 1.0) * a, a); }`,
  });
}

/** Dust motes drifting slowly in the light. */
export function dustMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time },
    vertexShader: /* glsl */`
      attribute float aPhase; uniform float uTime;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.13 + aPhase) * 0.8, mod(uTime * 0.12 + aPhase * 3.0, 6.0) - 3.0, cos(uTime * 0.11 + aPhase) * 0.8);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(40.0 / -mv.z, 1.0, 4.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `${SSTEP}
void main(){ float d = length(gl_PointCoord - 0.5); float a = sstep(0.5, 0.0, d) * 0.35; gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * a, a); }`,
  });
}

/** Falling log lines: vertical streaks that loop in the shader. */
export function rainMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOpacity: { value: 0.25 }, uTime: time, uScale: { value: 1 } },
    vertexShader: /* glsl */`${SSTEP}

      attribute float aSpeed;
      uniform float uTime, uScale;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(position.y - uTime * aSpeed, 45.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(220.0 * uScale / -mv.z, 1.0, 26.0);
        vA = sstep(0.0, 6.0, p.y) * sstep(45.0, 36.0, p.y);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`${SSTEP}

      uniform float uOpacity;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float streak = sstep(0.08, 0.0, abs(c.x)) * sstep(0.5, -0.5, c.y);
        gl_FragColor = vec4(vec3(0.5, 0.92, 1.0) * streak, streak * uOpacity * vA);
      }`,
  });
}

/** Rack status LEDs: blink pattern, calm mode and the alarm rack, all from uniforms. */
export function ledMaterial() {
  return withTime(new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uCalm: { value: 0 }, uAlarm: { value: 0 } }]),
    vertexShader: /* glsl */`
      #include <common>
      ${FOG_V}
      ${SSTEP}
      attribute vec2 aSeed;   // x: phase, y: 1 on the failing rack
      uniform float uTime, uCalm, uAlarm;
      varying vec3 vC;
      void main() {
        float blink = 0.62 + 0.38 * (0.5 + 0.5 * sin(uTime * (1.2 + aSeed.x * 2.4) + aSeed.x * 40.0));   // smooth pulse, no hard switching
        vec3 cyan = vec3(0.22, 0.88, 1.0), green = vec3(0.24, 1.0, 0.6), red = vec3(1.0, 0.18, 0.25);
        vec3 c = mix(cyan, green, step(0.8, aSeed.x)) * blink;
        c = mix(c, green * (0.6 + 0.5 * blink), uCalm);
        c = mix(c, red * (0.6 + 0.8 * (0.5 + 0.5 * sin(uTime * 8.0))), aSeed.y * uAlarm);
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        // LEDs far away cover less than a pixel and sparkle as the camera drifts: dim them with distance.
        vC = c * mix(0.25, 1.0, sstep(70.0, 25.0, -mvPosition.z));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      ${FOG_F}
      varying vec3 vC;
      void main() { gl_FragColor = vec4(vC * 1.6, 1.0);
        #include <fog_fragment>
      }`,
  }));
}

/** Swirling vortex inside the portal. */
export function portalMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: time, uBoost: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`${SSTEP}

      uniform float uTime, uBoost;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        // atan(0, 0) is undefined: at the exact centre it returned NaN, which the bloom spread over a whole frame.
        float r = length(p), a = r < 1e-4 ? 0.0 : atan(p.y, p.x);
        // A steady base glow with gentle, slow modulation: the former high-contrast rings swept dark bands across
        // the middle of the screen (measured swing 241 %); only the dive (uBoost) speeds it up.
        float swirl = sin(a * 5.0 + r * 9.0 - uTime * (0.7 + 6.0 * uBoost)) * 0.5 + 0.5;
        float rings = sin(r * 16.0 - uTime * (1.1 + 10.0 * uBoost)) * 0.5 + 0.5;
        float body = sstep(1.0, 0.15, r);
        float m = body * (0.4 + (0.12 + 0.2 * uBoost) * swirl + (0.08 + 0.2 * uBoost) * rings) + sstep(0.35, 0.0, r) * (0.5 + uBoost);
        vec3 col = mix(vec3(0.13, 0.75, 1.0), vec3(1.0, 0.36, 0.94), swirl * r);
        gl_FragColor = vec4(col * m, m * (0.55 + 0.45 * uBoost));
      }`,
  });
}

/** Glowing grid plane with a radial fade and a scanning ring (normal subspace or Q ceiling). */
export function gridMaterial(color, { scan = 0.0, density = 26.0, opacity = 0.9, fill = 0.06 } = {}) {
  // uFlash: a short burst when the threshold moves, so the eye follows the change.
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uColor: { value: new THREE.Color(color) }, uScan: { value: scan },
      uDensity: { value: density }, uOpacity: { value: opacity }, uFill: { value: fill }, uFlash: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`${SSTEP}

      uniform float uTime, uScan, uDensity, uOpacity, uFill, uFlash; uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 g = abs(fract(vUv * uDensity - 0.5) - 0.5) / max(fwidth(vUv * uDensity), vec2(1e-4));   // no 0/0 edge-on
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        vec2 c = vUv - 0.5;
        float r = length(c);
        float fade = sstep(0.72, 0.25, r);
        float edge = sstep(0.495, 0.5, max(abs(c.x), abs(c.y)));
        float wave = uScan * sstep(0.02, 0.0, abs(r - fract(uTime * 0.18) * 0.75));
        float a = (line * (0.55 + uFlash * 1.5) + uFill + uFlash * 0.35 + wave * 1.4) * fade + edge * (0.9 + uFlash);
        gl_FragColor = vec4(uColor * a, a * uOpacity);
      }`,
  });
}

/** Moving data packets along the floor lanes towards the portal. */
export function packetMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time },
    vertexShader: /* glsl */`${SSTEP}

      attribute vec2 aLane;   // x: lane offset, y: phase
      uniform float uTime;
      varying float vA;
      void main() {
        float z = 30.0 - mod(aLane.y * 72.0 + uTime * 9.0, 72.0);
        vA = sstep(30.0, 24.0, z) * sstep(-42.0, -36.0, z);
        vec3 p = position + vec3(aLane.x, 0.06, z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.3,0.95,1.0)*1.8, vA); }',
  });
}

/** Warp streaks between the portal and the galaxy, visible only while crossing. */
export function warpMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uOpacity: { value: 0 } },
    vertexShader: /* glsl */`
      uniform float uTime;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(300.0 / -mv.z, 1.0, 18.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`${SSTEP}

      uniform float uOpacity;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float s = sstep(0.5, 0.0, length(c));
        gl_FragColor = vec4(vec3(0.6, 0.85, 1.0) * s, s * uOpacity);
      }`,
  });
}

/** Log particles rising from the cabinets and flowing along the ceiling into the portal (cubic Bezier). */
export function streamMaterial(portal) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uPortal: { value: portal.clone() }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec3 aStart; attribute vec2 aSeed;   // x: phase, y: speed
      uniform float uTime; uniform vec3 uPortal;
      varying float vA; varying float vT;
      vec3 bez(vec3 a, vec3 b, vec3 c, vec3 d, float t) { float u = 1.0 - t;
        return u*u*u*a + 3.0*u*u*t*b + 3.0*u*t*t*c + t*t*t*d; }
      void main() {
        float t = fract(uTime * aSeed.y + aSeed.x);
        vec3 b = vec3(aStart.x, 9.6, aStart.z);
        vec3 c = vec3(aStart.x * 0.15, 10.8, mix(aStart.z, uPortal.z, 0.6));
        vec3 p = bez(aStart, b, c, uPortal, t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(240.0 / -mv.z, 1.5, 10.0) * (0.6 + 0.8 * t);
        vA = sin(3.14159 * t); vT = t;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity; varying float vA; varying float vT;
      void main() { float d = length(gl_PointCoord - 0.5); float a = exp(-d * 8.0) * vA * uOpacity;
        vec3 col = mix(vec3(0.25, 0.9, 1.0), vec3(1.0, 0.4, 0.95), vT);
        gl_FragColor = vec4(col * a * 1.6, a); }`,
  });
}

/** Holographic hexagon floor for the central aisle, with pulses travelling towards the portal. */
export function hexFloorMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      ${SSTEP}
      uniform float uTime; varying vec2 vUv;
      float hexDist(vec2 p) { p = abs(p); return max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x); }
      void main() {
        vec2 uv = vec2(vUv.x * 9.0, vUv.y * 74.0) * 1.4;
        vec2 r = vec2(1.0, 1.7320508), h = r * 0.5;
        vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        float edge = sstep(0.44, 0.5, hexDist(g));
        float pulse = sstep(0.06, 0.0, abs(fract(vUv.y * 3.0 + uTime * 0.35) - 0.5) - 0.42);
        float side = sstep(0.5, 0.2, abs(vUv.x - 0.5));
        float a2 = (edge * (0.16 + pulse * 0.8)) * side;
        gl_FragColor = vec4(vec3(0.22, 0.85, 1.0) * a2, a2);
      }`,
  });
}

