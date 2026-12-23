import * as THREE from 'three';
import type { Valley } from './files.ts';
import { COMMON, type Shared } from './shared.ts';

/** Leaves of the thorn tree and grass at the water. Both appear as the well fills. */
export class Plants {
  readonly root = new THREE.Group();
  private readonly grown = { value: 0 };

  constructor(shared: Shared, valley: Valley) {
    const uniforms = { ...shared, uGrown: this.grown };
    this.root.add(this.leaves(uniforms, valley.leaves), this.grass(uniforms, valley.grass));
  }

  set(share: number) {
    this.grown.value = share;
  }

  private leaves(uniforms: Record<string, THREE.IUniform>, at: Float32Array) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.setAttribute('at', new THREE.InstancedBufferAttribute(at, 3));
    geometry.instanceCount = at.length / 3;
    const material = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 at;
        uniform float uGrown;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vSeed;
        float hash1(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float seed = hash1(dot(at, vec3(12.9, 78.2, 37.7)));
          float other = hash1(seed * 91.7 + 3.1);
          float grown = smoothstep(seed, seed + 0.12, uGrown * 1.12);
          float turn = other * 6.2831853;
          float tilt = 0.35 + 1.0 * hash1(other * 17.0);
          vec3 a = vec3(cos(turn), 0.0, sin(turn));
          vec3 b = normalize(vec3(-sin(turn) * cos(tilt), sin(tilt), cos(turn) * cos(tilt)));
          float size = (0.13 + 0.11 * other) * grown;
          vec3 p = at + (a * position.x + b * position.y) * size;
          p += vec3(0.030, 0.010, 0.022) * sin(uTime * 1.4 + at.x * 1.7 + seed * 5.0);
          vUv = uv;
          vWorld = p;
          vSeed = seed;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${COMMON}
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vSeed;
        void main() {
          // a feather of small leaflets on both sides of a stalk
          vec2 p = vUv - vec2(0.5, 0.0);
          float row = p.y * 9.0;
          // from afar the leaflets run together into one slim leaf
          float near = 1.0 - smoothstep(0.10, 0.22, fwidth(row));
          float width = mix(0.24, 0.40, near) * sqrt(max(sin(3.14159 * clamp(p.y * 1.02, 0.0, 1.0)), 0.0));
          float leaflet = 1.0 - smoothstep(0.24, 0.40, abs(fract(row - abs(p.x) * 2.4) - 0.5));
          float shape = step(abs(p.x), width) * mix(1.0, leaflet, near);
          if (max(shape, step(abs(p.x), 0.018)) < 0.5) discard;
          vec3 v = normalize(vWorld - cameraPosition);
          float through = pow(max(dot(v, uSun), 0.0), 3.0);
          vec3 green = mix(vec3(0.030, 0.062, 0.022), vec3(0.082, 0.092, 0.028), vSeed);
          vec3 c = green * (vec3(0.42, 0.60, 0.78) + SUNLIGHT * (0.55 + 1.9 * through));
          gl_FragColor = vec4(haze(c, vWorld), 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }

  private grass(uniforms: Record<string, THREE.IUniform>, at: Float32Array) {
    const position: number[] = [];
    const bend: number[] = [];
    const faces: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const turn = (i / 9) * Math.PI * 2 + Math.sin(i * 5.1) * 0.6;
      const out = 0.012 + 0.045 * Math.abs(Math.sin(i * 3.7));
      const high = 0.62 + 0.38 * Math.abs(Math.sin(i * 2.3));
      const lean = 0.35 + 0.55 * Math.abs(Math.cos(i * 1.9));
      const start = position.length / 3;
      for (let k = 0; k < 4; k += 1) {
        const t = k / 3;
        const wide = 0.0085 * (1 - t * 0.94);
        const x = Math.cos(turn) * (out + lean * 0.42 * t * t);
        const z = Math.sin(turn) * (out + lean * 0.42 * t * t);
        for (const s of [-1, 1]) {
          position.push(x - Math.sin(turn) * wide * s, high * (t - 0.16 * lean * t * t), z + Math.cos(turn) * wide * s);
          bend.push(t);
        }
        if (k > 0) faces.push(start + k * 2 - 2, start + k * 2 - 1, start + k * 2, start + k * 2 - 1, start + k * 2 + 1, start + k * 2);
      }
    }
    const count = at.length / 3;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('bend', new THREE.Float32BufferAttribute(bend, 1));
    geometry.setIndex(faces);
    geometry.setAttribute('at', new THREE.InstancedBufferAttribute(at, 3));
    geometry.setAttribute('rank', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i / count), 1));
    geometry.instanceCount = count;
    const material = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 at;
        attribute float bend;
        attribute float rank;
        uniform float uGrown;
        uniform float uTime;
        varying float vBend;
        varying float vSeed;
        varying vec3 vWorld;
        void main() {
          float seed = fract(sin(rank * 913.7) * 43758.5453);
          float grown = smoothstep(rank * 0.9, rank * 0.9 + 0.10, uGrown + 0.045);
          float turn = seed * 6.2831853;
          float size = (0.20 + 0.20 * fract(seed * 7.3)) * grown;
          vec3 p = position * vec3(1.0, 1.0, 1.0) * size;
          p.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p.xz;
          float wind = sin(uTime * 1.6 + at.x * 1.3 + at.z * 0.9) + 0.5 * sin(uTime * 2.9 + at.x * 3.1);
          p.x += wind * 0.045 * bend * bend * size * 3.0;
          p += at;
          vBend = bend;
          vSeed = seed;
          vWorld = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${COMMON}
        varying float vBend;
        varying float vSeed;
        varying vec3 vWorld;
        void main() {
          vec3 v = normalize(vWorld - cameraPosition);
          float through = pow(max(dot(v, uSun), 0.0), 3.0);
          vec3 green = mix(vec3(0.040, 0.075, 0.024), vec3(0.165, 0.135, 0.050), vSeed * vSeed);
          vec3 c = green * (0.30 + 0.80 * vBend) * (vec3(0.45, 0.62, 0.78) + SUNLIGHT * (0.85 + 2.0 * through));
          gl_FragColor = vec4(haze(c, vWorld), 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** Powder snow over the ice, dust over the dry earth. */
export function makeAir(shared: Shared) {
  const count = 900;
  const at = new Float32Array(count * 4);
  let state = 5;
  const next = () => (state = (Math.imul(state, 48271) + 11) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < count; i += 1) at.set([next(), next(), next(), next()], i * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('at', new THREE.BufferAttribute(at, 4));
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uPixels: { value: 700 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 at;
      uniform float uTime;
      uniform float uPixels;
      uniform vec3 uSun;
      varying float vLight;
      varying float vWarm;
      void main() {
        const vec3 ROOM = vec3(16.0, 6.0, 16.0);
        vec3 drift = vec3(-0.34, -0.055, 0.12) * uTime * (0.5 + at.w);
        drift += 0.35 * vec3(sin(uTime * 0.5 + at.w * 40.0), sin(uTime * 0.7 + at.x * 30.0), cos(uTime * 0.4 + at.y * 50.0));
        vec3 p = mod(at.xyz * ROOM + drift - cameraPosition, ROOM) - ROOM * 0.5;
        vec3 v = normalize(p);
        p += cameraPosition;
        vWarm = smoothstep(-2.0, 2.0, 0.42 * p.x + 0.62 * p.z);
        vLight = (0.10 + 2.2 * pow(max(dot(v, uSun), 0.0), 6.0)) * smoothstep(0.6, 1.8, distance(p, cameraPosition));
        vLight *= 0.55 + 0.45 * sin(uTime * (2.0 + at.w * 5.0) + at.x * 60.0);
        vec4 view = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(uPixels * (0.0085 + 0.009 * at.w) / -view.z, 1.0, 9.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vLight;
      varying float vWarm;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float soft = smoothstep(0.5, 0.0, d);
        vec3 c = mix(vec3(0.62, 0.80, 1.0), vec3(1.0, 0.62, 0.32), vWarm);
        gl_FragColor = vec4(c * soft * vLight * 0.42, 1.0);
      }
    `,
  });
  const mesh = new THREE.Points(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}
