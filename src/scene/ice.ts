import * as THREE from 'three';
import { HALF, hewnBlock, stump } from './block.ts';
import type { Layout } from './files.ts';
import { COMMON, type Shared } from './shared.ts';

export type BlockView = {
  number: number;
  state: 'frozen' | 'kept' | 'cracked';
  /** 0.8 to 1.45, from the amount inside. */
  size: number;
  /** How far the wait has come, 0 to 1. */
  progress: number;
  /** The day has come and nobody has thawed it yet. */
  due: boolean;
};

const VARIANTS = 4;

const VERTEX = /* glsl */ `
attribute vec4 look;
attribute vec4 mood;
uniform float uGrow;
varying vec3 vP;
varying vec3 vN;
varying vec3 vWorld;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying vec4 vLook;
flat varying vec4 vMood;
void main() {
  vP = position;
  vN = normal;
  vLook = look;
  vMood = mood;
  if (mood.z > 0.5 && uGrow < 0.999) {
    // ice that forms or melts: lower, uneven on top, a little wider at the foot
    float uneven = 0.5 * sin(position.x * 7.0 + 2.0) + 0.5 * sin(position.z * 6.0 + position.x * 4.0);
    float high = max(uGrow * (1.0 + 0.34 * uneven * (1.0 - uGrow)), 0.015);
    float share = (position.y + 0.68) / 1.36;
    vP.y = -0.68 + share * 1.36 * high;
    vP.xz *= 1.0 + (1.0 - uGrow) * mix(0.10, -0.10, share);
    vN = normalize(vec3(normal.x, normal.y / max(high, 0.25), normal.z));
  }
  mat4 place = modelMatrix * instanceMatrix;
  vec4 world = place * vec4(vP, 1.0);
  vWorld = world.xyz;
  float size = length(place[0].xyz);
  vTurn = mat3(place[0].xyz, place[1].xyz, place[2].xyz) / size;
  vEye = transpose(vTurn) * (cameraPosition - place[3].xyz) / size;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D uCrowd;
uniform sampler2D uHero;
uniform sampler2D uHeroDepth;
uniform sampler2D uWipe;
uniform sampler2D uWords;
uniform vec4 uHeroCell;
uniform float uHeroDeep;
uniform float uHeroShown;
uniform float uCrack;
uniform float uGrow;
varying vec3 vP;
varying vec3 vN;
varying vec3 vWorld;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying vec4 vLook;  // variant (-1 for none), flip, frost, seed
flat varying vec4 vMood;  // hover, due, hero, height

const vec3 HALF = vec3(0.64, 0.68, 0.55);
const float FRAME = 1.56;
const float BASE = -0.105;
const vec3 DRINK = vec3(1.18, 0.41, 0.15);

float leave(vec3 p, vec3 d) {
  vec3 wall = sign(d) * HALF;
  if (vMood.z > 0.5 && d.y > 0.0) wall.y = mix(-HALF.y, HALF.y, uGrow);
  vec3 k = (wall - p) / d;
  return max(min(k.x, min(k.y, k.z)), 0.0);
}

vec4 picture(vec2 uv, float blur) {
  vec2 inside = step(vec2(0.004), uv) * step(uv, vec2(0.996));
  vec4 c;
  if (vMood.z > 0.5) {
    c = textureLod(uHero, uHeroCell.xy + clamp(uv, 0.004, 0.996) * uHeroCell.zw, blur);
  } else {
    vec2 cell = vec2(mod(vLook.x, 2.0), 1.0 - floor(vLook.x * 0.5));
    c = textureLod(uCrowd, (clamp(uv, 0.012, 0.988) + cell) * 0.5, blur);
  }
  return c * inside.x * inside.y;
}

void main() {
  float hero = vMood.z;
  vec3 n = normalize(vN);
  vec3 toEye = normalize(vEye - vP);
  float reach = distance(cameraPosition, vWorld);
  vec3 w = abs(n);
  vec2 flat2 = w.z > max(w.x, w.y) ? vP.xy : (w.x > w.y ? vP.zy : vP.xz);
  vec4 big = texture2D(uDetail, flat2 * 0.38 + vLook.w * 7.0);
  vec4 fine = texture2D(uDetail, flat2 * 1.9 + vLook.w * 3.0);

  // frost: thick along the edges and on top, thinner in the middle of a face
  vec3 e = HALF - abs(vP);
  float second = max(min(e.x, e.y), min(max(e.x, e.y), e.z));
  float rim = 1.0 - smoothstep(0.0, 0.17, second + (big.b - 0.5) * 0.20);
  float top = smoothstep(0.50, 0.85, n.y);
  float frost = vLook.z * smoothstep(0.42, 0.92, big.b + 0.10) + rim * 0.62;
  frost *= 0.45 + 0.95 * fine.b;
  frost = max(frost, top * 1.1);
  float clear = vMood.x * 0.45;
  if (hero > 0.5 && n.z > 0.5) {
    float wiped = texture2D(uWipe, vP.xy / (HALF.xy * 2.0) + 0.5).r;
    // the frost never hides the yeti of the block one is looking at
    float window = 1.0 - smoothstep(0.28, 0.66, length(vP.xy));
    clear = max(clear, max(wiped * 1.15, window * 0.70));
  }
  frost = clamp(frost * (1.0 - clear), 0.0, 1.0);

  vec2 slope = (big.rg - 0.5) * 0.34 + (fine.rg - 0.5) * (0.10 + 0.55 * frost);
  vec3 t1 = normalize(cross(vec3(0.001, 1.0, 0.002), n));
  vec3 t2 = cross(n, t1);
  vec3 m = normalize(n + (t1 * slope.x + t2 * slope.y) * smoothstep(40.0, 10.0, reach));

  vec3 r = refract(-toEye, m, 1.0 / 1.31) + 1e-4;
  vec3 p = clamp(vP, -HALF * 0.995, HALF * 0.995);
  float far = leave(p, r);
  vec3 sun = uSun * vTurn;

  // sunlight that found its way into the block, and the blue it gets from the sky
  vec3 mid = p + r * min(far, 0.8) * 0.5;
  float toSun = leave(mid, sun + 1e-4);
  vec3 glow = SUNLIGHT * exp(-toSun * DRINK * 2.3) * 0.62;
  glow += vec3(0.028, 0.105, 0.175) * (0.70 + 0.65 * mid.y / HALF.y);
  float pulse = 0.5 + 0.5 * sin(uTime * 1.9 + vLook.w * 6.0);
  glow += vMood.y * vec3(0.95, 0.42, 0.14) * (0.18 + 0.26 * pulse) * exp(-dot(mid, mid) * 2.2);

  float milk = mix(0.34, 2.4, frost) * (1.0 - 0.60 * clear);
  vec3 outPlace = vWorld + vTurn * (r * far);
  vec3 inner = around(outPlace, vTurn * r, 2.0) * exp(-DRINK * far * 1.25);
  inner = mix(inner, glow, 1.0 - exp(-milk * far));

  float yetiAt = 9.0;
  float covered = 0.0;
  if (vLook.x > -0.5) {
    // the picture turns after the viewer, so that it never thins out to a line
    float swing = atan(vEye.x, vEye.z);
    float front = 1.0 - smoothstep(0.22, 0.62, abs(swing));
    swing -= clamp(swing * 0.5, -0.30, 0.30);
    vec3 f = vec3(sin(swing), 0.0, cos(swing));
    vec3 side = vec3(f.z, 0.0, -f.x);
    // less bending than the ice itself, or the face would break in two at an edge of the block
    vec3 look = normalize(mix(-toEye, r, 0.38));
    float facing = min(dot(look, f), -0.12);
    float lift = 0.0;
    float carve = uHeroDeep * front;
    vec2 uv;
    float blur = clamp(log2(reach * 0.22), 0.0, 5.0) + frost * 2.2;
    if (hero > 0.5) blur = clamp(log2(reach * 0.45), 0.0, 5.0) + frost * 3.0;
    for (int i = 0; i < 4; i++) {
      yetiAt = (lift - dot(p, f)) / facing;
      vec3 q = p + look * yetiAt;
      uv = vec2(dot(q, side) * vLook.y / FRAME + 0.5, (q.y + HALF.y - BASE) / FRAME);
      float chest = smoothstep(0.12, 0.55, uv.y);
      uv.y -= 0.0065 * chest * sin(uTime * 1.25 + vLook.w * 6.28);
      if (hero < 0.5 || carve < 0.01) break;
      lift = (textureLod(uHeroDepth, uv, blur * 0.5).r - 0.30) * 0.92 * carve;
    }
    vec4 y = yetiAt > 0.0 ? picture(uv, blur) : vec4(0.0);
    if (hero > 0.5) y *= uHeroShown;
    vec3 fur = pow(y.rgb / max(y.a, 0.004), vec3(2.2)) * 1.42;
    fur *= 0.60 + glow * 1.25;
    fur *= exp(-DRINK * yetiAt * 0.72);
    fur = mix(fur, glow, 1.0 - exp(-milk * 0.50 * yetiAt));
    inner = mix(inner, fur, y.a);
    covered = y.a;
  }

  // old fractures and bubbles of air
  for (int i = 0; i < 3; i++) {
    float k = vLook.w * 31.0 + float(i) * 5.7;
    vec3 plane = normalize(vec3(hash(vec2(k, 1.0)) - 0.5, hash(vec2(k, 2.0)) - 0.5, 0.35 + 0.4 * hash(vec2(k, 3.0))));
    float at = ((hash(vec2(k, 4.0)) - 0.5) * 0.75 - dot(p, plane)) / (dot(r, plane) - 1e-4);
    if (at > 0.0 && at < far && (at < yetiAt || covered < 0.5)) {
      vec3 h = p + r * at;
      vec4 net = textureLod(uDetail, h.xy * 0.52 + k, 1.0);
      float patch_ = smoothstep(0.60, 0.86, net.b) * smoothstep(0.02, 0.28, net.a);
      inner += (glow * 1.1 + 0.02) * patch_ * 0.65;
      vec2 dots = h.xy * 15.0 + k;
      vec2 id = floor(dots);
      float seed = hash(id);
      float big = 0.05 + 0.17 * seed * seed;
      float from = length(fract(dots) - 0.5 - (vec2(hash(id + 7.0), hash(id + 9.0)) - 0.5) * 0.55);
      float air = (1.0 - smoothstep(big * 0.75, big, from)) * (0.30 + 0.70 * smoothstep(big * 0.30, big * 0.85, from));
      inner += air * step(0.84, hash(id + 3.0)) * glow * 0.50 * (1.0 - smoothstep(3.0, 8.0, reach));
    }
  }

  vec3 normal = vTurn * m;
  float sunny = max(dot(normal, uSun), 0.0);
  vec3 open = mix(vec3(0.085, 0.140, 0.205), vec3(0.215, 0.325, 0.430), normal.y * 0.5 + 0.5);
  vec3 white = vec3(0.86, 0.92, 0.97) * (open + SUNLIGHT * sunny * 0.62) + glow * 0.30;
  vec3 c = mix(inner, white, frost * 0.90);

  // the promise, carved into the front and filled with frost
  if (hero > 0.5 && n.z > 0.6) {
    vec2 at = vec2(vP.x / 1.10 + 0.5, (vP.y + 0.60) / 0.55);
    if (at.y > 0.0 && at.y < 1.0 && at.x > 0.0 && at.x < 1.0) {
      float word = texture2D(uWords, at).r;
      float edge = texture2D(uWords, at + vec2(-0.0055, 0.0100)).r;
      c *= 1.0 - 0.62 * edge * (1.0 - word);
      c = mix(c, vec3(0.90, 0.96, 1.0) * (open * 1.9 + SUNLIGHT * sunny * 0.6 + 0.10), word * 0.95);
    }
  }

  // cracks run out from the place that was hit
  if (hero > 0.5 && uCrack > 0.001) {
    vec2 hit = n.z > 0.5 ? vP.xy - vec2(0.12, 0.10) : vec2(e.z + 0.62, flat2.y - 0.10 + flat2.x * 0.3);
    float far2 = length(hit);
    float bend = texture2D(uDetail, flat2 * 0.55 + 0.21).b - 0.5;
    float jag = texture2D(uDetail, flat2 * 2.3 + 0.63).b - 0.5;
    float around_ = atan(hit.y, hit.x) / 6.2831853 + bend * 0.045 + jag * 0.010;
    float reached = 1.0 - smoothstep(uCrack * 1.55 - 0.12, uCrack * 1.55, far2 + bend * 0.5);
    float spokes = around_ * 13.0;
    float one = abs(fract(spokes) - 0.5) / 13.0 * 6.2831853 * far2;
    float two = abs(fract(spokes * 2.0 + 0.31) - 0.5) / 26.0 * 6.2831853 * far2;
    float shell = far2 * 4.6 + bend * 0.7 + jag * 0.25 + hash(vec2(floor(spokes), 5.0)) * 0.9;
    float three = abs(fract(shell) - 0.5) / 4.6;
    float line = (1.0 - smoothstep(0.004, 0.013, one)) + 0.7 * (1.0 - smoothstep(0.002, 0.008, two)) * step(0.30, far2);
    line += 0.8 * (1.0 - smoothstep(0.002, 0.009, three)) * step(0.45, hash(vec2(floor(spokes), floor(shell))));
    // pieces between the cracks turn white one by one
    float piece = hash(vec2(floor(spokes), floor(shell)) + 11.0);
    float bruise = step(0.72, piece) * 0.30 + (1.0 - smoothstep(0.0, 0.22, far2)) * 0.55;
    c = mix(c, vec3(0.62, 0.78, 0.88) * (0.55 + sunny) + glow * 0.5, clamp(line * 0.85 + bruise, 0.0, 1.0) * reached);
  }

  vec3 mirror = reflect(-toEye, m);
  float fresnel = 0.025 + 0.975 * pow(1.0 - max(dot(toEye, m), 0.0), 5.0);
  vec3 worldMirror = vTurn * mirror;
  c += around(vWorld, worldMirror, 2.0) * fresnel * (1.0 - 0.75 * frost);
  float shine = pow(max(dot(worldMirror, uSun), 0.0), mix(260.0, 26.0, frost));
  c += SUNLIGHT * shine * mix(3.2, 0.10, frost);
  c += glow * rim * 0.35;
  c += vMood.x * vec3(0.030, 0.085, 0.105);

  // snow blown against the foot, in the colour of the ground around it
  float foot = 1.0 - smoothstep(0.02, 0.20, vP.y + HALF.y + (big.b - 0.5) * 0.22);
  vec3 bank = floorAt(vWorld.xz + (vTurn * n).xz * 0.34, 1.5) * vec3(0.92, 1.0, 1.08);
  c = mix(c, bank, foot);
  gl_FragColor = vec4(haze(c, vWorld), 1.0);
}
`;

type Group = {
  mesh: THREE.InstancedMesh;
  look: THREE.InstancedBufferAttribute;
  mood: THREE.InstancedBufferAttribute;
  slots: number[];
};

/** Dark ground right under a block, where the sky does not reach. */
function makeContact() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xz;
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vec2 q = abs(vAt) - vec2(0.60, 0.52);
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float dark = 0.62 * exp(-max(d, 0.0) * 5.5) * smoothstep(0.85, 0.45, max(d, 0.0));
        gl_FragColor = vec4(1.0 - dark * vec3(1.0, 0.88, 0.74), 1.0);
      }
    `,
  });
}

export type Pick = { number: number; slot: number; point: THREE.Vector3; local: THREE.Vector3 };

export class IceField {
  readonly root = new THREE.Group();
  readonly material: THREE.ShaderMaterial;
  readonly places: { position: THREE.Vector3; turn: number }[];
  /** Places that belong to the story, not to a block on chain. */
  private readonly staged = new Map<number, BlockView | null>();
  private readonly free: number[];
  private readonly groups: Record<string, Group> = {};
  private readonly awake: THREE.InstancedMesh;
  private readonly awakeLook: THREE.InstancedBufferAttribute;
  private standing: { at: THREE.Vector3; size: number; flip: number; seed: number }[] = [];
  private order = '';
  private readonly contact: THREE.InstancedMesh;
  private real: BlockView[] = [];
  private views: (BlockView | null)[];
  private hovered = -1;
  private hero = -1;
  /** While something happens to the block in focus, the picture runs ahead of the chain or behind it. */
  private heroState: BlockView['state'] | null = null;

  constructor(
    shared: Shared,
    layout: Layout,
    staged: number[],
    pictures: { crowd: THREE.Texture; hero: THREE.Texture; depth: THREE.Texture; waving: THREE.Texture; wipe: THREE.Texture; words: THREE.Texture },
  ) {
    this.places = layout.slots.map(([x, y, z], i) => {
      const jitter = Math.sin(i * 12.9898) * 0.16;
      return { position: new THREE.Vector3(x, y, z), turn: Math.atan2(-0.4 - x, 13.5 - z) * 0.85 + jitter };
    });
    this.views = this.places.map(() => null);
    for (const slot of staged) this.staged.set(slot, null);
    this.free = this.places.map((_, slot) => slot).filter((slot) => !this.staged.has(slot));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uCrowd: { value: pictures.crowd },
        uHero: { value: pictures.hero },
        uHeroDepth: { value: pictures.depth },
        uHeroCell: { value: new THREE.Vector4(0, 0, 1, 1) },
        uHeroDeep: { value: 1 },
        uHeroShown: { value: 1 },
        uWipe: { value: pictures.wipe },
        uWords: { value: pictures.words },
        uCrack: { value: 0 },
        uGrow: { value: 1 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    for (let i = 0; i < 3; i += 1) this.addGroup(`frozen${i}`, hewnBlock(i));
    for (let i = 0; i < 2; i += 1) this.addGroup(`cracked${i}`, stump(i));
    this.addGroup('kept0', stump(4));

    const plane = new THREE.PlaneGeometry(1, 1);
    plane.translate(0, 0.5, 0);
    this.awake = new THREE.InstancedMesh(plane, this.makeAwake(shared, pictures.waving), this.places.length);
    this.awakeLook = new THREE.InstancedBufferAttribute(new Float32Array(this.places.length * 4), 4);
    plane.setAttribute('look', this.awakeLook);
    this.awake.count = 0;
    this.awake.frustumCulled = false;
    this.awake.renderOrder = 4;

    const ground = new THREE.PlaneGeometry(3.0, 2.8);
    ground.rotateX(-Math.PI / 2);
    this.contact = new THREE.InstancedMesh(ground, makeContact(), this.places.length);
    this.contact.count = 0;
    this.contact.frustumCulled = false;
    this.root.add(this.contact, this.awake);
  }

  private addGroup(name: string, geometry: THREE.BufferGeometry) {
    const room = this.places.length;
    const mesh = new THREE.InstancedMesh(geometry, this.material, room);
    const look = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
    const mood = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
    geometry.setAttribute('look', look);
    geometry.setAttribute('mood', mood);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.layers.enable(1);
    this.root.add(mesh);
    this.groups[name] = { mesh, look, mood, slots: [] };
  }

  /** Yetis that got up: they sit on what is left of the ice and wave from time to time. */
  private makeAwake(shared: Shared, waving: THREE.Texture) {
    return new THREE.ShaderMaterial({
      uniforms: { ...shared, uMap: { value: waving } },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        attribute vec4 look;
        varying vec2 vUv;
        varying vec3 vWorld;
        flat varying vec4 vLook;
        void main() {
          vUv = uv;
          vLook = look;
          vec3 foot = instanceMatrix[3].xyz;
          float size = length(instanceMatrix[0].xyz);
          vec3 away = normalize(vec3(cameraPosition.x - foot.x, 0.0, cameraPosition.z - foot.z));
          vec3 side = vec3(away.z, 0.0, -away.x);
          vec3 world = foot + side * position.x * size + vec3(0.0, position.y * size, 0.0) + away * 0.12;
          vWorld = world;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${COMMON}
        uniform sampler2D uMap;
        varying vec2 vUv;
        varying vec3 vWorld;
        flat varying vec4 vLook;
        void main() {
          float t = fract(uTime * 0.055 + vLook.w);
          float wave = smoothstep(0.62, 0.70, t) * smoothstep(1.0, 0.92, t);
          float frame = floor(wave * (5.5 + 1.49 * sin(uTime * 7.0 + vLook.w * 20.0)));
          vec2 uv = vec2(vLook.y > 0.0 ? vUv.x : 1.0 - vUv.x, vUv.y);
          vec2 at = vec2((clamp(uv.x, 0.01, 0.99) + mod(frame, 4.0)) / 4.0, (uv.y + 1.0 - floor(frame / 4.0)) / 2.0);
          vec4 c = texture2D(uMap, at);
          if (c.a < 0.01) discard;
          vec3 fur = pow(c.rgb / c.a, vec3(2.2)) * 1.05;
          gl_FragColor = vec4(haze(fur, vWorld) * c.a, c.a);
        }
      `,
    });
  }

  /** The valley has fewer places than there are numbers, so a new block takes over the place of an old one. */
  slotOf(number: number) {
    return this.free[(number - 1) % this.free.length]!;
  }

  set(blocks: BlockView[]) {
    this.real = blocks;
    this.refresh();
  }

  setStaged(slot: number, view: BlockView | null) {
    const old = this.staged.get(slot);
    if (JSON.stringify(old) === JSON.stringify(view)) return;
    this.staged.set(slot, view);
    this.refresh();
  }

  view(slot: number) {
    return this.views[slot] ?? null;
  }

  slot(number: number) {
    const slot = this.slotOf(number);
    return this.views[slot]?.number === number ? slot : -1;
  }

  isStaged(slot: number) {
    return this.staged.has(slot);
  }

  hover(slot: number) {
    if (slot === this.hovered) return;
    this.hovered = slot;
    this.refresh();
  }

  setHero(slot: number, state: BlockView['state'] | null) {
    if (slot === this.hero && state === this.heroState) return;
    this.hero = slot;
    this.heroState = state;
    this.refresh();
  }

  variant(slot: number) {
    const number = this.views[slot]?.number ?? 1;
    return [0, 2, 1, 0, 3, 1, 0, 2][number % 8]! % VARIANTS;
  }

  flip(slot: number) {
    return ((this.views[slot]?.number ?? 1) * 7) % 5 < 2 ? -1 : 1;
  }

  matrix(slot: number, target = new THREE.Matrix4()) {
    const place = this.places[slot]!;
    const size = this.views[slot]?.size ?? 1;
    return target.compose(
      new THREE.Vector3(place.position.x, place.position.y + HALF.y * size - 0.07, place.position.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), place.turn),
      new THREE.Vector3(size, size, size),
    );
  }

  /** Lowers one block to a share of its height for the shadow pass. Returns the way back. */
  squash(slot: number, share: number) {
    if (share > 0.999) return () => {};
    for (const { mesh, slots } of Object.values(this.groups)) {
      const index = slots.indexOf(slot);
      if (index < 0) continue;
      const before = new THREE.Matrix4();
      mesh.getMatrixAt(index, before);
      const low = new THREE.Matrix4().makeTranslation(0, -HALF.y * (1 - share), 0).multiply(new THREE.Matrix4().makeScale(1, Math.max(share, 0.01), 1));
      mesh.setMatrixAt(index, before.clone().multiply(low));
      mesh.instanceMatrix.needsUpdate = true;
      return () => {
        mesh.setMatrixAt(index, before);
        mesh.instanceMatrix.needsUpdate = true;
      };
    }
    return () => {};
  }

  private refresh() {
    this.views = this.places.map((_, slot) => this.staged.get(slot) ?? null);
    for (const block of this.real) {
      const slot = this.slotOf(block.number);
      const old = this.views[slot];
      if (!old || old.number < block.number) this.views[slot] = block;
    }
    for (const group of Object.values(this.groups)) group.slots = [];
    this.standing = [];
    this.order = '';
    let shadows = 0;
    const matrix = new THREE.Matrix4();
    this.views.forEach((plain, slot) => {
      if (!plain) return;
      const view = slot === this.hero && this.heroState ? { ...plain, state: this.heroState } : plain;
      // the hero melts and grows as one piece, so it keeps its whole block until it is broken
      const whole = view.state === 'frozen' || (view.state === 'kept' && slot === this.hero);
      const name = whole ? `frozen${view.number % 3}` : view.state === 'cracked' ? `cracked${view.number % 2}` : 'kept0';
      const group = this.groups[name]!;
      const index = group.slots.length;
      group.slots.push(slot);
      this.matrix(slot, matrix);
      this.contact.setMatrixAt(shadows, new THREE.Matrix4().multiplyMatrices(matrix, new THREE.Matrix4().makeTranslation(0, 0.105 / view.size - HALF.y, 0)));
      shadows += 1;
      if (view.state === 'kept' && slot !== this.hero) {
        this.standing.push({ at: this.places[slot]!.position, size: view.size, flip: this.flip(slot), seed: (view.number * 0.381966) % 1 });
        matrix.multiply(new THREE.Matrix4().makeTranslation(0, -HALF.y * 0.66, 0)).multiply(new THREE.Matrix4().makeScale(1.12, 0.34, 1.12));
      }
      group.mesh.setMatrixAt(index, matrix);
      const frost = 0.78 - 0.50 * view.progress;
      const flip = slot === this.hero ? 1 : this.flip(slot);
      group.look.setXYZW(index, whole ? this.variant(slot) : -1, flip, frost, (view.number * 0.618034) % 1);
      group.mood.setXYZW(index, slot === this.hovered ? 1 : 0, view.due && view.state === 'frozen' ? 1 : 0, slot === this.hero ? 1 : 0, 1);
    });
    for (const group of Object.values(this.groups)) {
      group.mesh.count = group.slots.length;
      group.mesh.instanceMatrix.needsUpdate = true;
      group.look.needsUpdate = true;
      group.mood.needsUpdate = true;
    }
    this.contact.count = shadows;
    this.contact.instanceMatrix.needsUpdate = true;
  }

  /** Fur has soft edges, so the yetis that are up have to be drawn from the back to the front. */
  sort(eye: THREE.Vector3) {
    const sorted = this.standing.map((y, i) => ({ y, i, far: y.at.distanceToSquared(eye) })).sort((a, b) => b.far - a.far);
    const order = sorted.map(({ i }) => i).join();
    if (order === this.order && this.awake.count === sorted.length) return;
    this.order = order;
    sorted.forEach(({ y }, i) => {
      this.awake.setMatrixAt(i, new THREE.Matrix4().makeScale(1.56 * y.size, 1, 1).setPosition(y.at.x, y.at.y - 0.13 * y.size, y.at.z));
      this.awakeLook.setXYZW(i, 0, y.flip, 0, y.seed);
    });
    this.awake.count = sorted.length;
    this.awake.instanceMatrix.needsUpdate = true;
    this.awakeLook.needsUpdate = true;
  }

  /** The block a ray meets first, tested against plain boxes. */
  pick(ray: THREE.Ray): Pick | null {
    let best: Pick | null = null;
    let nearest = Infinity;
    const box = new THREE.Box3(HALF.clone().negate(), HALF.clone());
    const inverse = new THREE.Matrix4();
    const point = new THREE.Vector3();
    this.views.forEach((view, slot) => {
      if (!view) return;
      const matrix = this.matrix(slot);
      const local = ray.clone().applyMatrix4(inverse.copy(matrix).invert());
      if (!local.intersectBox(box, point)) return;
      const world = point.clone().applyMatrix4(matrix);
      const distance = world.distanceTo(ray.origin);
      if (distance < nearest) {
        nearest = distance;
        best = { number: view.number, slot, point: world, local: point.clone() };
      }
    });
    return best;
  }
}
