import * as THREE from 'three';
import type { Layout, Valley } from './files.ts';
import { COMMON, type Shared } from './shared.ts';

/** Ground height at a place, read from the same grid the floor is drawn with. */
export function groundReader(valley: Valley) {
  const { columns, rows } = valley.layout.floor;
  const at = valley.floor.getAttribute('position').array;
  const low = Math.asinh(-19 / 9);
  const high = Math.asinh(47 / 9);
  return (x: number, z: number) => {
    const u = THREE.MathUtils.clamp((Math.asinh((x * Math.sinh(2.3)) / 34) / 2.3) * 0.5 + 0.5, 0, 0.9999) * (columns - 1);
    const v = THREE.MathUtils.clamp((Math.asinh((3 - z) / 9) - low) / (high - low), 0, 0.9999) * (rows - 1);
    const c = Math.floor(u);
    const r = Math.floor(v);
    const y = (a: number, b: number) => at[(b * columns + a) * 3 + 1]!;
    const top = y(c, r) * (1 - u + c) + y(c + 1, r) * (u - c);
    const end = y(c, r + 1) * (1 - u + c) + y(c + 1, r + 1) * (u - c);
    return top * (1 - v + r) + end * (v - r);
  };
}

const RUSH = 4;

const WATER = /* glsl */ `
${COMMON}
uniform vec4 uRush[${RUSH}];

vec3 ripple(vec2 a, vec2 b) {
  vec2 n = texture2D(uDetail, a).rg + texture2D(uDetail, b).rg - 1.0;
  return vec3(n.x, 0.0, n.y);
}

vec3 waterColour(vec3 world, vec3 n, float depth, float foam) {
  vec3 v = normalize(world - cameraPosition);
  vec3 up = reflect(v, n);
  up.y = abs(up.y);
  float fresnel = 0.02 + 0.80 * pow(1.0 - max(dot(-v, n), 0.0), 4.0);
  vec2 bed = world.xz + refract(v, n, 0.75).xz * depth * 1.4;
  vec3 ground = floorAt(bed, 1.0);
  ground = mix(vec3(dot(ground, vec3(0.33))), ground, 0.62);
  vec3 below = ground * exp(-vec3(3.6, 1.05, 0.70) * depth * 3.2) * 0.85;
  below += vec3(0.002, 0.026, 0.040) * (1.0 - exp(-depth * 3.0));
  // ripples mirror the blue overhead as well, not only the bright edge of the sky
  vec3 mirror = mix(skyAt(up), vec3(0.045, 0.165, 0.270), 0.42);
  vec3 c = mix(below, mirror, fresnel);
  c += SUNLIGHT * pow(max(dot(up, uSun), 0.0), 180.0) * 3.0;
  vec3 white = vec3(0.60, 0.74, 0.84) * 0.66 + SUNLIGHT * 0.12;
  return mix(c, white, foam);
}
`;

/** The stream from the glacier to the well, and the rushes that run down it when a block breaks. */
export class Stream {
  readonly mesh: THREE.Mesh;
  readonly length: number;
  private readonly rush = Array.from({ length: RUSH }, () => new THREE.Vector4(-9, 0, 0, 0));
  private readonly points: THREE.Vector3[];
  private readonly run: number[];

  constructor(shared: Shared, layout: Layout) {
    const { stream } = layout;
    this.points = stream.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.run = [0];
    for (let i = 1; i < stream.length; i += 1) {
      this.run.push(this.run[i - 1]! + Math.hypot(stream[i]![0] - stream[i - 1]![0], stream[i]![2] - stream[i - 1]![2]));
    }
    this.length = this.run.at(-1)!;

    const across = 13;
    const position = new Float32Array(stream.length * across * 3);
    const flow = new Float32Array(stream.length * across * 3);
    const side = new Float32Array(stream.length * across * 2);
    const faces: number[] = [];
    stream.forEach(([x, y, z, half], i) => {
      const a = stream[Math.max(i - 1, 0)]!;
      const b = stream[Math.min(i + 1, stream.length - 1)]!;
      const reach = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const sx = (b[2] - a[2]) / reach;
      const sz = -(b[0] - a[0]) / reach;
      for (let k = 0; k < across; k += 1) {
        const s = (k / (across - 1)) * 2 - 1;
        const at = (i * across + k) * 3;
        position.set([x + sx * s * half * 1.32, y, z + sz * s * half * 1.32], at);
        flow.set([s * 1.32, this.run[i]!, half], at);
        side.set([sx, sz], (i * across + k) * 2);
        if (i > 0 && k > 0) {
          const q = i * across + k;
          faces.push(q - across - 1, q - 1, q, q - across - 1, q, q - across);
        }
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('flow', new THREE.BufferAttribute(flow, 3));
    geometry.setAttribute('side', new THREE.BufferAttribute(side, 2));
    geometry.setIndex(faces);

    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uRush: { value: this.rush } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 flow;
        attribute vec2 side;
        uniform vec4 uRush[${RUSH}];
        varying vec3 vFlow;
        varying vec2 vSide;
        varying vec3 vWorld;
        varying float vRush;
        void main() {
          vFlow = flow;
          vSide = side;
          vRush = 0.0;
          for (int i = 0; i < ${RUSH}; i++) {
            float d = flow.y - uRush[i].x;
            vRush += uRush[i].y * (d > 0.0 ? exp(-d * d * 2.2) : exp(-d * d * 0.055));
          }
          vec3 p = position;
          p.y += vRush * 0.15 * (1.0 - 0.45 * flow.x * flow.x);
          vWorld = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${WATER}
        varying vec3 vFlow;
        varying vec2 vSide;
        varying vec3 vWorld;
        varying float vRush;
        void main() {
          if (distance(vWorld.xz, uWell.xz) < uWell.w * 0.96) discard;
          float s = vFlow.x;
          float pace = 0.72 + 0.9 * min(vRush, 1.0);
          vec2 a = vec2(s * vFlow.z * 0.55, vFlow.y * 0.30 - uTime * 0.20);
          vec2 b = vec2(s * vFlow.z * 1.15 + 0.4, vFlow.y * 0.70 - uTime * 0.36);
          vec2 n2 = texture2D(uDetail, a).rg + texture2D(uDetail, b).rg - 1.0;
          float reach = distance(cameraPosition, vWorld);
          n2 += (texture2D(uDetail, vec2(s * vFlow.z * 3.4 + 0.2, vFlow.y * 2.3 - uTime * 0.72 * pace)).rg - 0.5) * 0.8;
          n2 *= (0.36 + 0.60 * min(vRush, 1.2)) * (1.0 - smoothstep(8.0, 60.0, reach));
          vec2 along = vec2(-vSide.y, vSide.x);
          vec3 n = normalize(vec3(vSide.x * n2.x + along.x * n2.y, 1.0, vSide.y * n2.x + along.y * n2.y));

          float edge = texture2D(uDetail, vWorld.xz * 0.9).b - 0.5;
          float deep = 1.0 - smoothstep(0.35, 1.04 + edge * 0.32 + 0.20 * min(vRush, 1.0), abs(s));
          float froth = texture2D(uDetail, vec2(s * vFlow.z * 1.7, vFlow.y * 0.42 - uTime * 0.31 * pace)).b;
          float fine = texture2D(uDetail, vec2(s * vFlow.z * 4.3, vFlow.y * 1.6 - uTime * 0.80 * pace)).b;
          float bank = smoothstep(0.55, 1.0, abs(s));
          float tiny = texture2D(uDetail, vec2(s * vFlow.z * 9.0, vFlow.y * 5.2 - uTime * 1.7 * pace)).b;
          // foam is a net with holes, torn along the current
          float net = texture2D(uDetail, vec2(s * vFlow.z * 1.25 + froth * 0.10, vFlow.y * 0.62 - uTime * 0.40 * pace + fine * 0.05)).a;
          float lace = 1.0 - smoothstep(0.05, 0.42, net + (tiny - 0.5) * 0.35);
          float foam = lace * smoothstep(0.52, 0.86, froth + 0.20 * bank) * 0.55;
          foam += min(vRush, 1.3) * (lace * 0.75 + smoothstep(0.62, 0.95, fine * 0.55 + tiny * 0.55)) * smoothstep(0.28, 0.70, froth + 0.18 * bank);
          vec3 c = waterColour(vWorld, n, 0.05 + 0.30 * deep, clamp(foam, 0.0, 0.92));
          c += min(vRush, 1.2) * vec3(0.006, 0.045, 0.062) * (0.3 + 0.9 * fine);
          float alpha = smoothstep(0.0, 0.16, deep);
          gl_FragColor = vec4(haze(c, vWorld), alpha);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Point on the stream, `t` from 0 at the glacier to 1 at the well. */
  at(t: number, out = new THREE.Vector3()) {
    const want = THREE.MathUtils.clamp(t, 0, 1) * this.length;
    let i = 1;
    while (i < this.run.length - 1 && this.run[i]! < want) i += 1;
    const span = this.run[i]! - this.run[i - 1]!;
    return out.lerpVectors(this.points[i - 1]!, this.points[i]!, span > 0 ? (want - this.run[i - 1]!) / span : 0);
  }

  /** Place on the stream that is closest to a point, slightly further down so that side waters join at an angle. */
  nearest(x: number, z: number, further = 0) {
    let best = Infinity;
    let at = 0;
    this.points.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    });
    return Math.min(this.run[at]! + further, this.length - 0.4) / this.length;
  }

  setRush(index: number, t: number, strength: number) {
    this.rush[index]!.set(t * this.length, strength, 0, 0);
  }
}

/** Thin threads of meltwater from every earning block down to the stream. */
export class Threads {
  readonly mesh: THREE.Mesh;

  constructor(shared: Shared) {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uRush: { value: Array.from({ length: RUSH }, () => new THREE.Vector4()) }, uShown: { value: 1 } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        attribute vec4 flow;
        varying vec4 vFlow;
        varying vec3 vWorld;
        void main() {
          vFlow = flow;
          vWorld = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${WATER}
        varying vec4 vFlow;
        varying vec3 vWorld;
        void main() {
          float s = vFlow.x;
          vec4 wave = texture2D(uDetail, vec2(s * 0.10 + vFlow.w, vFlow.y * 0.9 - uTime * 0.17));
          float broad = 0.42 + (wave.b - 0.5) * 0.95;
          float wet = 1.0 - smoothstep(broad * 0.6, 1.0, abs(s));
          float core = 1.0 - smoothstep(broad * 0.45, broad, abs(s));
          vec3 v = normalize(vWorld - cameraPosition);
          vec3 n = normalize(vec3((wave.r - 0.5) * 1.1 + s * 0.6, 1.0, (wave.g - 0.5) * 1.1));
          vec3 up = reflect(v, n);
          up.y = abs(up.y);
          float fresnel = 0.03 + 0.42 * pow(1.0 - max(dot(-v, n), 0.0), 4.0);
          vec3 ground = floorAt(vWorld.xz, 0.0);
          // it cuts a blue channel into snow and leaves earth dark
          float snow = smoothstep(0.0, 0.10, ground.b - ground.r * 0.62);
          vec3 soaked = mix(ground * vec3(0.34, 0.36, 0.40), ground * vec3(0.42, 0.78, 1.02), snow);
          vec3 body = mix(soaked * 0.62, vec3(0.030, 0.150, 0.225), snow * 0.75);
          vec3 c = mix(soaked, mix(body, mix(skyAt(up), vec3(0.05, 0.20, 0.32), 0.35), fresnel), core);
          // drops of light on their way down
          float at = (vFlow.y - uTime * 0.50 + vFlow.w * 3.0) * 0.85 + wave.b * 0.5;
          float pearl = exp(-pow((fract(at) - 0.5) * 7.5, 2.0)) * (1.0 - smoothstep(0.0, broad * 0.8, abs(s)));
          c += pearl * vec3(0.20, 0.52, 0.66);
          gl_FragColor = vec4(haze(c, vWorld), max(wet * 0.62, core * 0.95) * vFlow.z);
        }
      `,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  set(sources: { x: number; z: number; turn: number; size: number; seed: number }[], stream: Stream, ground: (x: number, z: number) => number) {
    const steps = 40;
    const position: number[] = [];
    const flow: number[] = [];
    const faces: number[] = [];
    const p = new THREE.Vector3();
    for (const source of sources) {
      const out = 0.52 * source.size;
      const a = new THREE.Vector2(source.x + Math.sin(source.turn) * out, source.z + Math.cos(source.turn) * out);
      stream.at(stream.nearest(source.x, source.z, 1.5), p);
      const b = new THREE.Vector2(p.x, p.z);
      const heading = new THREE.Vector2(Math.sin(source.turn), Math.cos(source.turn)).multiplyScalar(1.5).add(a);
      const reach = a.distanceTo(b);
      let run = 0;
      let last = a.clone();
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const sway = Math.sin(t * Math.PI) * 0.28;
        const x = (1 - t) ** 2 * a.x + 2 * t * (1 - t) * heading.x + t * t * b.x + Math.sin(t * reach * 2.1 + source.seed * 20) * sway;
        const z = (1 - t) ** 2 * a.y + 2 * t * (1 - t) * heading.y + t * t * b.y + Math.cos(t * reach * 1.7 + source.seed * 31) * sway;
        const here = new THREE.Vector2(x, z);
        const step = here.clone().sub(last);
        run += step.length();
        if (i === 0) step.copy(heading).sub(a);
        step.normalize();
        const half = 0.075 + 0.065 * t;
        const strength = Math.min(1, t * 9) * Math.min(1, (1 - t) * 14);
        for (const s of [-1, 1]) {
          const px = x + step.y * half * s;
          const pz = z - step.x * half * s;
          position.push(px, Math.max(ground(px, pz) + 0.012, p.y), pz);
          flow.push(s, run, strength, source.seed);
        }
        if (i > 0) {
          const k = position.length / 3 - 4;
          faces.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
        last = here;
      }
    }
    this.mesh.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 4));
    geometry.setIndex(faces);
    this.mesh.geometry = geometry;
  }
}

/** The water inside the well and the thin fall that feeds it. */
export class WellWater {
  readonly root = new THREE.Group();
  private readonly surface: THREE.Mesh;
  private readonly fall: THREE.Mesh;
  private readonly uniforms: { uSplash: { value: number }; uFrom: { value: THREE.Vector3 }; uLevel: { value: number } };
  private readonly inlet: THREE.Vector3;

  constructor(shared: Shared, layout: Layout) {
    const [x, , z] = layout.wellAt;
    const [ex, , ez] = layout.stream[layout.stream.length - 14]!;
    const inward = new THREE.Vector3(x - ex, 0, z - ez).normalize();
    this.inlet = new THREE.Vector3(x, 0, z).addScaledVector(inward, -layout.wellRadius * 0.96);
    this.inlet.y = layout.stream.at(-1)![1];
    this.uniforms = {
      uSplash: { value: 0 },
      uFrom: { value: this.inlet.clone().addScaledVector(inward, 0.30) },
      uLevel: { value: -1.6 },
    };
    const uniforms = { ...shared, ...this.uniforms, uRush: { value: Array.from({ length: RUSH }, () => new THREE.Vector4()) } };

    const disc = new THREE.CircleGeometry(layout.wellRadius * 1.06, 64);
    disc.rotateX(-Math.PI / 2);
    this.surface = new THREE.Mesh(
      disc,
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */ `
          varying vec3 vWorld;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vWorld = world.xyz;
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `,
        fragmentShader: /* glsl */ `
          ${WATER}
          uniform float uSplash;
          uniform vec3 uFrom;
          uniform float uLevel;
          varying vec3 vWorld;
          void main() {
            vec2 p = vWorld.xz - uFrom.xz;
            float d = length(p);
            float ring = sin(d * 34.0 - uTime * 7.5) * exp(-d * 2.6) * (0.16 + 0.55 * uSplash);
            vec2 n2 = (texture2D(uDetail, vWorld.xz * 0.45 + uTime * 0.02).rg + texture2D(uDetail, vWorld.xz * 0.8 - uTime * 0.027).rg - 1.0) * 0.20;
            n2 += p / max(d, 0.02) * ring;
            vec3 n = normalize(vec3(n2.x, 1.0, n2.y));
            vec3 v = normalize(vWorld - cameraPosition);
            vec3 r = reflect(v, n);
            r.y = abs(r.y);
            // the mirror shows the wall above the water, and the sky through the mouth of the well
            vec2 o = vWorld.xz - uWell.xz;
            float a = max(dot(r.xz, r.xz), 1e-4);
            float b = dot(o, r.xz);
            float away = (sqrt(max(b * b - a * (dot(o, o) - uWell.w * uWell.w * 1.12), 0.0)) - b) / a;
            float high = vWorld.y + r.y * away;
            vec3 wall = mix(vec3(0.016, 0.011, 0.010), vec3(0.30, 0.135, 0.060), smoothstep(-0.9, 0.7, high));
            vec3 mirror = mix(wall, skyAt(r), smoothstep(0.70, 0.95, high));
            float fresnel = 0.05 + 0.95 * pow(1.0 - max(dot(-v, n), 0.0), 4.0);
            float edge = distance(vWorld.xz, uWell.xz) / uWell.w;
            float stirred = exp(-d * 2.1);
            vec3 body = mix(vec3(0.002, 0.026, 0.042), vec3(0.010, 0.120, 0.150), stirred * (0.75 + 0.5 * uSplash));
            float web = texture2D(uDetail, vWorld.xz * 0.62 + n2 * 0.35 + vec2(uTime * 0.012, -uTime * 0.009)).a;
            body += vec3(0.010, 0.075, 0.085) * (1.0 - smoothstep(0.0, 0.34, web)) * (0.25 + 0.75 * stirred);
            vec3 c = mix(body, mirror, 0.10 + 0.90 * fresnel);
            c += vec3(0.24, 0.40, 0.46) * smoothstep(0.045, 0.16, ring) * 0.5;
            vec3 toFlame = normalize(uLantern - vWorld);
            float glint = max(dot(r, toFlame), 0.0);
            c += vec3(1.0, 0.46, 0.13) * (pow(glint, 220.0) * 5.0 + pow(glint, 14.0) * 0.10);
            float froth = texture2D(uDetail, vWorld.xz * 1.8 + vec2(uTime * 0.1, -uTime * 0.13)).b;
            float foam = smoothstep(0.34 + 0.45 * uSplash, 0.02, d + (froth - 0.5) * 0.35) * (0.55 + 0.45 * uSplash);
            c = mix(c, vec3(0.50, 0.62, 0.68), foam * smoothstep(0.30, 0.70, froth));
            c *= 0.34 + 0.66 * smoothstep(1.03, 0.62, edge);
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      }),
    );
    this.surface.position.set(x, -1.6, z);

    const sheet = new THREE.PlaneGeometry(1, 1, 8, 20);
    sheet.translate(0, -0.5, 0);
    const across = new THREE.Vector3(inward.z, 0, -inward.x);
    this.fall = new THREE.Mesh(
      sheet,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uInlet: { value: this.inlet }, uIn: { value: inward }, uAcross: { value: across } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          uniform vec3 uInlet;
          uniform vec3 uIn;
          uniform vec3 uAcross;
          uniform float uLevel;
          uniform float uSplash;
          varying vec2 vAt;
          varying vec3 vWorld;
          void main() {
            float down = -position.y;
            float drop = (uInlet.y - uLevel) * down;
            float throwOut = sqrt(max(drop, 0.0)) * 0.22 * (1.0 + uSplash * 0.5);
            float half_ = mix(0.36, 0.20, down) * (0.75 + 0.35 * uSplash);
            vec3 p = uInlet + uIn * (throwOut + 0.02) + uAcross * position.x * 2.0 * half_;
            p.y -= drop;
            vAt = vec2(position.x * 2.0, drop);
            vWorld = p;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          ${WATER}
          uniform float uSplash;
          varying vec2 vAt;
          varying vec3 vWorld;
          void main() {
            float strand = texture2D(uDetail, vec2(vAt.x * 0.42, vAt.y * 0.10 - uTime * 0.42)).b;
            float fine = texture2D(uDetail, vec2(vAt.x * 1.4, vAt.y * 0.22 - uTime * 0.75)).b;
            float body = smoothstep(1.0, 0.45, abs(vAt.x) + (strand - 0.5) * 0.7);
            float thin = smoothstep(0.30 - 0.25 * uSplash, 0.80, strand * 0.65 + fine * 0.45);
            vec3 c = mix(vec3(0.10, 0.26, 0.31), vec3(0.62, 0.74, 0.80), thin);
            c += vec3(1.0, 0.46, 0.13) * 0.20 * smoothstep(1.7, 0.3, distance(vWorld, uLantern));
            gl_FragColor = vec4(c, body * (0.34 + 0.60 * thin));
          }
        `,
      }),
    );
    this.fall.frustumCulled = false;
    this.fall.renderOrder = 3;

    // wet earth under the last bit of the stream, where the ring of stones is open
    const width = 1.5;
    const from = Math.atan2(-inward.z, -inward.x) - width / 2;
    const sill = new THREE.BufferGeometry();
    const spots: number[] = [];
    const joins: number[] = [];
    const rings = [[0.985, -3], [0.985, -0.33], [1.03, -0.27], [1.75, -0.27]] as const;
    for (let i = 0; i <= 24; i += 1) {
      const angle = from + (width * i) / 24;
      for (const [wide, y] of rings) {
        spots.push(x + Math.cos(angle) * layout.wellRadius * wide, y, z + Math.sin(angle) * layout.wellRadius * wide);
      }
      for (let k = 0; i > 0 && k < rings.length - 1; k += 1) {
        const q = i * rings.length + k;
        joins.push(q, q - rings.length, q + 1, q + 1, q - rings.length, q + 1 - rings.length);
      }
    }
    sill.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
    sill.setIndex(joins);
    const earth = new THREE.Mesh(
      sill,
      new THREE.ShaderMaterial({
        uniforms,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec3 vWorld;
          void main() {
            vWorld = position;
            gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          ${WATER}
          varying vec3 vWorld;
          void main() {
            float rough = texture2D(uDetail, vec2(vWorld.x + vWorld.z, vWorld.y) * 0.9).b;
            vec3 c = vec3(0.050, 0.030, 0.021) * (0.45 + rough) * (0.25 + 0.75 * smoothstep(-1.3, -0.2, vWorld.y));
            c += vec3(1.0, 0.46, 0.13) * 0.035 * smoothstep(1.9, 0.4, distance(vWorld, uLantern));
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      }),
    );
    this.root.add(this.surface, this.fall, earth);
  }

  set(level: number, splash: number) {
    this.surface.position.y = level;
    this.uniforms.uLevel.value = level;
    this.uniforms.uSplash.value = splash;
  }
}
