import * as THREE from 'three';
import { HALF } from './block.ts';
import { COMMON, type Shared } from './shared.ts';

export const WAKE = { columns: 6, rows: 4, frames: 24 };

/** The yeti of the block in focus, outside the ice. Its place matches the picture inside the ice. */
export class HeroYeti {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: {
    uMap: { value: THREE.Texture };
    uFrame: { value: number };
    uFade: { value: number };
    uFoot: { value: THREE.Vector3 };
    uScale: { value: number };
    uTurn: { value: number };
    uFlip: { value: number };
    uSink: { value: number };
    uStill: { value: number };
  };
  private readonly frames: THREE.Texture;

  constructor(shared: Shared, map: THREE.Texture) {
    this.frames = map;
    this.uniforms = {
      uMap: { value: map },
      uFrame: { value: 0 },
      uFade: { value: 1 },
      uFoot: { value: new THREE.Vector3() },
      uScale: { value: 1 },
      uTurn: { value: 0 },
      uFlip: { value: 1 },
      uSink: { value: 0 },
      uStill: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, ...this.uniforms },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        uniform vec3 uFoot;
        uniform float uScale;
        uniform float uTurn;
        uniform float uSink;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec2 away = cameraPosition.xz - uFoot.xz;
          // same turn as the picture in the ice
          float swing = atan(away.x, away.y);
          float off = atan(sin(swing - uTurn), cos(swing - uTurn));
          float turn = uTurn + off - clamp(off * 0.5, -0.30, 0.30);
          vec3 side = vec3(cos(turn), 0.0, -sin(turn));
          vWorld = uFoot + side * position.x * 1.56 * uScale + vec3(0.0, (uv.y * 1.56 - 0.105 - uSink) * uScale, 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${COMMON}
        uniform sampler2D uMap;
        uniform float uFrame;
        uniform float uFade;
        uniform float uFlip;
        uniform float uStill;
        varying vec2 vUv;
        varying vec3 vWorld;
        vec4 frame(float i, vec2 uv) {
          i = clamp(i, 0.0, ${(WAKE.frames - 1).toFixed(1)});
          vec2 cell = vec2(mod(i, ${WAKE.columns.toFixed(1)}), ${(WAKE.rows - 1).toFixed(1)} - floor(i / ${WAKE.columns.toFixed(1)}));
          return texture2D(uMap, (clamp(uv, 0.004, 0.996) + cell) / vec2(${WAKE.columns.toFixed(1)}, ${WAKE.rows.toFixed(1)}));
        }
        void main() {
          vec2 uv = vec2(uFlip > 0.0 ? vUv.x : 1.0 - vUv.x, vUv.y);
          vec2 breath = uv;
          breath.y -= 0.0065 * smoothstep(0.12, 0.55, uv.y) * sin(uTime * 1.25);
          vec4 c = uStill > 0.5
            ? texture2D(uMap, vUv)
            : mix(frame(floor(uFrame), breath), frame(floor(uFrame) + 1.0, breath), fract(uFrame));
          c *= uFade;
          if (c.a < 0.004) discard;
          vec3 fur = pow(c.rgb / c.a, vec3(2.2)) * 1.10;
          gl_FragColor = vec4(haze(fur, vWorld) * c.a, c.a);
        }
      `,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4.5;
    this.mesh.visible = false;
  }

  /** `share` 0 is asleep, 1 is awake with a raised hand. A `print` stands there in its place. */
  set(place: THREE.Matrix4, turn: number, share: number, fade: number, sink: number, print: THREE.Texture | null) {
    this.mesh.visible = fade > 0.004;
    if (!this.mesh.visible) return;
    const size = new THREE.Vector3().setFromMatrixScale(place).x;
    this.uniforms.uFoot.value.setFromMatrixPosition(place);
    this.uniforms.uFoot.value.y -= HALF.y * size;
    this.uniforms.uScale.value = size;
    this.uniforms.uTurn.value = turn;
    this.uniforms.uFrame.value = THREE.MathUtils.clamp(share, 0, 1) * (WAKE.frames - 1);
    this.uniforms.uFade.value = fade;
    this.uniforms.uSink.value = sink;
    this.uniforms.uMap.value = print ?? this.frames;
    this.uniforms.uStill.value = print ? 1 : 0;
  }

  /** The part of the picture that holds one frame, for the ice shader. */
  static cell(share: number, out: THREE.Vector4) {
    const i = Math.round(THREE.MathUtils.clamp(share, 0, 1) * (WAKE.frames - 1));
    return out.set((i % WAKE.columns) / WAKE.columns, 1 - (Math.floor(i / WAKE.columns) + 1) / WAKE.rows, 1 / WAKE.columns, 1 / WAKE.rows);
  }
}

/** A cloud of powder snow that covers what a breaking block leaves behind. */
export class Puff {
  readonly mesh: THREE.Points;
  private readonly at = { value: new THREE.Vector3() };
  private readonly age = { value: -1 };

  constructor(shared: Shared, pixels: { value: number }) {
    const count = 90;
    const seeds = new Float32Array(count * 4);
    let state = 37;
    const next = () => (state = (Math.imul(state, 48271) + 11) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < seeds.length; i += 1) seeds[i] = next();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    this.mesh = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { ...shared, uAt: this.at, uAge: this.age, uPixels: pixels },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          attribute vec4 seed;
          uniform vec3 uAt;
          uniform float uAge;
          uniform float uPixels;
          varying float vFade;
          varying vec2 vTurn;
          void main() {
            float a = seed.x * 6.2831853;
            float out_ = (0.35 + 0.95 * seed.y) * (1.0 - exp(-uAge * (1.6 + seed.z)));
            vec3 p = uAt + vec3(cos(a) * out_, 0.15 + (0.25 + 0.85 * seed.z) * (1.0 - exp(-uAge * 1.8)) - 0.10 * uAge, sin(a) * out_);
            p.x -= uAge * 0.12;
            vFade = smoothstep(0.0, 0.10, uAge) * exp(-uAge * (0.75 + 0.7 * seed.w));
            vTurn = vec2(cos(seed.w * 6.28 + uAge * 0.4), sin(seed.w * 6.28 + uAge * 0.4));
            vec4 view = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * view;
            gl_PointSize = min(uPixels * (0.30 + 0.45 * seed.y) * (0.6 + 0.7 * min(uAge, 2.0)) / -view.z, 420.0);
          }
        `,
        fragmentShader: /* glsl */ `
          ${COMMON}
          varying float vFade;
          varying vec2 vTurn;
          void main() {
            vec2 p = gl_PointCoord - 0.5;
            p = mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * p;
            float d = length(p) * 2.0;
            float wisp = texture2D(uDetail, p * 0.30 + vTurn * 0.4).b;
            float soft = smoothstep(1.0, 0.15, d + (wisp - 0.5) * 0.9);
            vec3 c = mix(vec3(0.33, 0.45, 0.58), vec3(1.05, 0.86, 0.74), 0.45 + 0.4 * p.x);
            gl_FragColor = vec4(c, soft * vFade * 0.30);
          }
        `,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  set(place: THREE.Vector3, age: number) {
    this.mesh.visible = age > 0 && age < 6;
    this.at.value.copy(place);
    this.age.value = age;
  }
}
