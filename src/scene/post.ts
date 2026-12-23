import * as THREE from 'three';

const SCREEN = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const LEVELS = 6;

/** Glow, tone and grain. The scene itself is drawn in linear light. */
export class Post {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly full: THREE.WebGLRenderTarget;
  private readonly steps: THREE.WebGLRenderTarget[] = [];
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly last: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.full = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    for (let i = 0; i < LEVELS; i += 1) {
      this.steps.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra = {}) =>
      new THREE.ShaderMaterial({ vertexShader: SCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });

    this.down = pass(
      /* glsl */ `
        uniform sampler2D uFrom;
        uniform vec2 uTexel;
        uniform float uFirst;
        varying vec2 vUv;
        vec3 take(vec2 o) {
          vec3 c = min(texture2D(uFrom, vUv + o * uTexel).rgb, vec3(24.0));
          float peak = max(c.r, max(c.g, c.b));
          return uFirst > 0.5 ? c * smoothstep(0.75, 2.4, peak) / (1.0 + peak * 0.12) : c;
        }
        void main() {
          vec3 c = take(vec2(0.0)) * 0.5;
          c += (take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0))) * 0.125;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      { uFrom: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
    );
    this.up = pass(
      /* glsl */ `
        uniform sampler2D uFrom;
        uniform vec2 uTexel;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(uFrom, vUv).rgb * 0.25;
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.7853982;
            float even = mod(float(i), 2.0);
            c += texture2D(uFrom, vUv + vec2(cos(a), sin(a)) * mix(1.0, 1.4142, even) * uTexel).rgb * mix(0.125, 0.0625, even);
          }
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      { uFrom: { value: null }, uTexel: { value: new THREE.Vector2() } },
      { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true },
    );
    this.last = pass(
      /* glsl */ `
        #include <tonemapping_pars_fragment>
        uniform sampler2D uFrom;
        uniform sampler2D uGlow;
        uniform float uTime;
        uniform float uDim;
        uniform vec2 uSize;
        varying vec2 vUv;
        float hash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        void main() {
          vec3 c = texture2D(uFrom, vUv).rgb;
          c += texture2D(uGlow, vUv).rgb * 0.085;
          c = AgXToneMapping(c);
          c = sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb;
          // a little more depth in the shadows and colour in the middle
          float grey = dot(c, vec3(0.299, 0.587, 0.114));
          c = max(mix(vec3(grey), c, 1.34), 0.0);
          c = pow(c, vec3(1.10));
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.42);
          vec2 q = (vUv - 0.5) * vec2(min(uSize.x / uSize.y, 1.9) / 1.6, 1.0);
          c *= 1.0 - 0.42 * smoothstep(0.35, 0.95, length(q));
          c *= 1.0 - uDim;
          c += (hash(vUv * uSize + fract(uTime) * 91.0) - 0.5) * 0.020;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      {
        uFrom: { value: this.full.texture },
        uGlow: { value: this.steps[0]!.texture },
        uTime: { value: 0 },
        uDim: { value: 0 },
        uSize: { value: new THREE.Vector2() },
        toneMappingExposure: { value: 1.12 },
      },
    );
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setSize(width: number, height: number) {
    this.full.setSize(width, height);
    let w = width;
    let h = height;
    for (const step of this.steps) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      step.setSize(w, h);
    }
    this.last.uniforms.uSize!.value.set(width, height);
  }

  private pass(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number, dim: number) {
    const { renderer } = this;
    renderer.setRenderTarget(this.full);
    renderer.clear();
    renderer.render(scene, camera);

    let from = this.full;
    this.steps.forEach((step, i) => {
      this.down.uniforms.uFrom!.value = from.texture;
      this.down.uniforms.uTexel!.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.uFirst!.value = i === 0 ? 1 : 0;
      this.pass(this.down, step);
      from = step;
    });
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i -= 1) {
      const small = this.steps[i]!;
      this.up.uniforms.uFrom!.value = small.texture;
      this.up.uniforms.uTexel!.value.set(1 / small.width, 1 / small.height);
      this.pass(this.up, this.steps[i - 1]!);
    }
    renderer.autoClear = auto;

    this.last.uniforms.uTime!.value = time;
    this.last.uniforms.uDim!.value = dim;
    this.pass(this.last, null);
  }
}
