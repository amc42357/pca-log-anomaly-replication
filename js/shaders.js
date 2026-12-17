// GPU materials. Everything that moves every frame (rain, LEDs, pulses, portal, floor, ceiling) is
// animated in the shaders from a single time uniform, so the CPU uploads nothing per frame.
import * as THREE from 'three';

export const time = { value: 0 };

/** Shares the global clock with a material whose uniforms were cloned by UniformsUtils.merge. */
const withTime = (m) => { m.uniforms.uTime = time; return m; };

const FOG_V = '#include <fog_pars_vertex>';
const FOG_F = '#include <fog_pars_fragment>';

/** Holographic spheres: fresnel rim, pulsing alarms and a highlighted selection. */
export function sphereMaterial() {
  return withTime(new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uHover: { value: -1 }, uSelected: { value: -1 }, uDim: { value: 0 },
    }]),
    vertexShader: /* glsl */`
      #include <common>
      ${FOG_V}
      attribute float aFlag;
      uniform float uTime, uHover, uSelected, uDim;
      varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vFlag; varying float vFocus;
      void main() {
        float id = float(gl_InstanceID);
        float pulse = aFlag > 0.5 ? 1.0 + 0.22 * sin(uTime * 5.0 + id * 1.7) : 1.0;
        float focus = (abs(id - uSelected) < 0.5 ? 1.0 : 0.0) + (abs(id - uHover) < 0.5 ? 0.6 : 0.0);
        vec3 p = position * pulse * (1.0 + 0.35 * min(focus, 1.0));
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vV = normalize(-mvPosition.xyz);
        vC = instanceColor; vFlag = aFlag; vFocus = focus;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      ${FOG_F}
      uniform float uTime, uDim, uSelected;
      varying vec3 vN; varying vec3 vV; varying vec3 vC; varying float vFlag; varying float vFocus;
      void main() {
        float ndv = clamp(dot(normalize(vN), vV), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.2);
        float core = pow(ndv, 3.0);
        vec3 col = vC * (0.28 + 0.55 * core) + vC * rim * 1.6 + vec3(1.0) * rim * 0.25;
        col *= 1.0 + vFlag * 0.35 * (0.5 + 0.5 * sin(uTime * 5.0));
        col += vec3(1.0) * rim * vFocus * 1.4;
        float dim = (uSelected >= 0.0 && vFocus < 0.5) ? 1.0 - 0.8 * uDim : 1.0;
        gl_FragColor = vec4(col * dim, 1.0);
        #include <fog_fragment>
      }`,
  }));
}

/** Falling log lines: vertical streaks that loop in the shader. */
export function rainMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOpacity: { value: 0.25 }, uTime: time, uScale: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aSpeed;
      uniform float uTime, uScale;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(position.y - uTime * aSpeed, 45.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(220.0 * uScale / -mv.z, 1.0, 26.0);
        vA = smoothstep(0.0, 6.0, p.y) * smoothstep(45.0, 36.0, p.y);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float streak = smoothstep(0.08, 0.0, abs(c.x)) * smoothstep(0.5, -0.5, c.y);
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
      attribute vec2 aSeed;   // x: phase, y: 1 on the failing rack
      uniform float uTime, uCalm, uAlarm;
      varying vec3 vC;
      void main() {
        float blink = step(0.35, fract(sin(floor(uTime * (1.5 + aSeed.x * 3.0)) * 43758.5 + aSeed.x * 91.0)));
        vec3 cyan = vec3(0.22, 0.88, 1.0), green = vec3(0.24, 1.0, 0.6), red = vec3(1.0, 0.18, 0.25);
        vec3 c = mix(cyan, green, step(0.8, aSeed.x)) * (0.25 + 0.95 * blink);
        c = mix(c, green * (0.6 + 0.5 * blink), uCalm);
        c = mix(c, red * (0.6 + 0.8 * (0.5 + 0.5 * sin(uTime * 8.0))), aSeed.y * uAlarm);
        vC = c;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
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
    fragmentShader: /* glsl */`
      uniform float uTime, uBoost;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p), a = atan(p.y, p.x);
        float swirl = sin(a * 6.0 + r * 14.0 - uTime * (2.0 + 6.0 * uBoost)) * 0.5 + 0.5;
        float rings = sin(r * 40.0 - uTime * (4.0 + 10.0 * uBoost)) * 0.5 + 0.5;
        float m = smoothstep(1.0, 0.2, r) * (0.35 * swirl + 0.25 * rings) + smoothstep(0.35, 0.0, r) * (0.6 + uBoost);
        vec3 col = mix(vec3(0.13, 0.75, 1.0), vec3(1.0, 0.36, 0.94), swirl * r);
        gl_FragColor = vec4(col * m, m * (0.55 + 0.45 * uBoost));
      }`,
  });
}

/** Glowing grid plane with a radial fade and a scanning ring (normal subspace or Q ceiling). */
export function gridMaterial(color, { scan = 0.0, density = 26.0, opacity = 0.9, fill = 0.06 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uColor: { value: new THREE.Color(color) }, uScan: { value: scan },
      uDensity: { value: density }, uOpacity: { value: opacity }, uFill: { value: fill } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      uniform float uTime, uScan, uDensity, uOpacity, uFill; uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 g = abs(fract(vUv * uDensity - 0.5) - 0.5) / fwidth(vUv * uDensity);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        vec2 c = vUv - 0.5;
        float r = length(c);
        float fade = smoothstep(0.72, 0.25, r);
        float edge = smoothstep(0.495, 0.5, max(abs(c.x), abs(c.y)));
        float wave = uScan * smoothstep(0.02, 0.0, abs(r - fract(uTime * 0.18) * 0.75));
        float a = (line * 0.55 + uFill + wave * 1.4) * fade + edge * 0.9;
        gl_FragColor = vec4(uColor * a, a * uOpacity);
      }`,
  });
}

/** Moving data packets along the floor lanes towards the portal. */
export function packetMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time },
    vertexShader: /* glsl */`
      attribute vec2 aLane;   // x: lane offset, y: phase
      uniform float uTime;
      varying float vA;
      void main() {
        float z = 30.0 - mod(aLane.y * 72.0 + uTime * 9.0, 72.0);
        vA = smoothstep(30.0, 24.0, z) * smoothstep(-42.0, -36.0, z);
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
    fragmentShader: /* glsl */`
      uniform float uOpacity;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float s = smoothstep(0.5, 0.0, length(c));
        gl_FragColor = vec4(vec3(0.6, 0.85, 1.0) * s, s * uOpacity);
      }`,
  });
}

/** Final cinematic pass: vignette, chromatic aberration (stronger while crossing) and fine grain. */
export const CinematicShader = {
  uniforms: { tDiffuse: { value: null }, uTime: time, uAberration: { value: 0.0015 }, uVignette: { value: 1.1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uAberration, uVignette;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main() {
      vec2 d = vUv - 0.5;
      vec2 off = d * uAberration * (1.0 + 4.0 * dot(d, d));
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= 1.0 - uVignette * dot(d, d);
      col += (hash(vUv * 731.0) - 0.5) * 0.018;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
