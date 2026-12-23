import * as THREE from 'three';
import { HALF } from './block.ts';
import { makePrint, Wipe, Words } from './canvas.ts';
import { makeDetail } from './detail.ts';
import { loadPicture, loadValley } from './files.ts';
import { IceField, type BlockView } from './ice.ts';
import { makeBaked, makeBark, makeFloor, makeLantern, makeSky } from './land.ts';
import { makeAir, Plants } from './plants.ts';
import { Post } from './post.ts';
import { Shards } from './shards.ts';
import { makeShared } from './shared.ts';
import { along, copyShot, Follower, shot, type Shot } from './shot.ts';
import { groundReader, Stream, Threads, WellWater } from './water.ts';
import { HeroYeti, Puff } from './yeti.ts';

export type StageBlock = BlockView & { earning: boolean };

export type Mode = { kind: 'story' } | { kind: 'form' } | { kind: 'block'; number: number } | { kind: 'well' };

export type Hover = { number: number; staged: boolean; x: number; y: number };

export type Pick = { number: number; staged: boolean };

/** What happens to the block in focus. */
type Act = {
  slot: number;
  grow: number;
  wake: number;
  /** 0 to 1 while cracks run through the ice. */
  strain: number;
  /** Seconds since it broke, negative while it is whole. */
  broken: number;
  /** Way of the rush from the block to the well, 0 to 1, or -1 for none. */
  rush: number;
};

type Play = { kind: 'freeze' | 'thaw' | 'crack'; slot: number; started: number; ends: number; done: () => void };

const KEPT = 0;
const BROKEN = 2;
const STAGED: Record<number, StageBlock> = {
  [KEPT]: { number: 0, state: 'frozen', size: 1.12, progress: 0.35, due: false, earning: true },
  [BROKEN]: { number: 3, state: 'frozen', size: 1.12, progress: 0.2, due: false, earning: false },
};

// Moments of the story, in sections of the page.
const WAKES = 2.92;
const SWITCH = 3.72;
const BREAKS = 4.16;

const EMPTY = -2.45;
const FULL = -0.62;

const { smoothstep, lerp, clamp, damp } = THREE.MathUtils;

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(33, 1, 0.12, 400);
  private readonly post: Post;
  private readonly shared = makeShared();
  onHover: (hover: Hover | null) => void = () => {};
  onPick: (pick: Pick | null) => void = () => {};
  private readonly canvas: HTMLCanvasElement;
  private readonly wipe = new Wipe();
  private readonly words = new Words();
  private readonly pixels = { value: 700 };

  private field!: IceField;
  private stream!: Stream;
  private threads!: Threads;
  private water!: WellWater;
  private plants!: Plants;
  private shards!: Shards;
  private puff!: Puff;
  private yeti!: HeroYeti;
  private ground!: (x: number, z: number) => number;
  private keys!: { t: number; shot: Shot }[];
  private wellShot!: Shot;
  private sleeping!: THREE.Texture;
  private waking!: THREE.Texture;

  private readonly shade = new THREE.WebGLRenderTarget(2048, 1024, { depthTexture: new THREE.DepthTexture(2048, 1024, THREE.FloatType) });
  private readonly sunCamera = new THREE.OrthographicCamera(-27, 27, 8, -8, 1, 130);
  private readonly depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false });
  private shadeStale = true;

  private follower!: Follower;
  private readonly goal = shot([0, 0, 0], [0, 0, 0], 33);
  private mode: Mode = { kind: 'story' };
  private scrollGoal = 0;
  private scroll = 0;
  private form = { size: 1.12, share: 0.1, shown: 0, now: 0 };
  private formWords = '';
  private blockWords = '';
  private print: THREE.Texture | null = null;
  private play: Play | null = null;
  private level = { goal: 0, now: 0 };
  private splash = 0;

  private best: { key: string; shot: Shot } = { key: '', shot: shot([0, 0, 0], [0, 0, 0], 33) };
  /** Changes whenever a block comes, goes or breaks. */
  private crowd = '';
  /** A long way is flown in an arc, over the heads of the others. */
  private readonly flight = { to: new THREE.Vector3(), way: 0, high: 0 };

  private readonly pointer = { x: 0, y: 0, inside: false, over: false };
  private readonly sway = { x: 0, y: 0 };
  private readonly ray = new THREE.Raycaster();
  private hovered = -1;

  private time = 0;
  private last = 0;
  private born = 0;
  private running = false;
  private slow = 0;
  private quick = 0;
  private ratio: number;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly off: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    this.ratio = Math.min(devicePixelRatio, 1.6);
    this.post = new Post(this.renderer);
  }

  async load(base: string) {
    const picture = (name: string, options = {}) => loadPicture(`${base}${name}`, options);
    const [valley, range, skySmall, floor, glacier, well, sleeping, depth, crowd, waving, waking] = await Promise.all([
      loadValley(base),
      picture('range.webp', { mipmaps: false, wrapS: true }),
      picture('sky-small.webp', { mipmaps: false, wrapS: true }),
      picture('floor.webp'),
      picture('glacier.webp'),
      picture('well.webp'),
      picture('yeti-asleep.webp', { premultiply: true }),
      picture('yeti-depth.webp'),
      picture('yeti-crowd.webp', { premultiply: true }),
      picture('yeti-waving.webp', { premultiply: true }),
      picture('yeti-waking.webp', { premultiply: true }),
    ]);
    const { shared, scene } = this;
    const { layout } = valley;
    this.sleeping = sleeping;
    this.waking = waking;
    shared.uSky.value = skySmall;
    shared.uDetail.value = makeDetail();
    shared.uFloor.value = floor;
    shared.uSun.value.set(...layout.sun).normalize();
    shared.uShade.value = this.shade.depthTexture;
    shared.uWell.value.set(layout.wellAt[0], 0, layout.wellAt[2], layout.wellRadius);
    shared.uLantern.value.set(...layout.lantern);

    this.ground = groundReader(valley);
    this.field = new IceField(shared, layout, [KEPT, BROKEN], {
      crowd, waving, depth, hero: sleeping, wipe: this.wipe.texture, words: this.words.texture,
    });
    this.stream = new Stream(shared, layout);
    this.threads = new Threads(shared);
    this.water = new WellWater(shared, layout);
    this.plants = new Plants(shared, valley);
    this.shards = new Shards(shared);
    this.puff = new Puff(shared, this.pixels);
    this.yeti = new HeroYeti(shared, waking);
    const air = makeAir(shared);
    (air.material as THREE.ShaderMaterial).uniforms.uPixels = this.pixels;
    scene.add(
      makeSky(shared, range),
      makeFloor(shared, valley),
      makeBaked(shared, valley.glacier, glacier, 'ice'),
      makeBaked(shared, valley.well, well, 'stone'),
      makeBark(shared, valley.bark),
      this.field.root,
      this.stream.mesh,
      this.threads.mesh,
      this.water.root,
      this.plants.root,
      this.shards.mesh,
      this.puff.mesh,
      this.yeti.mesh,
      makeLantern(shared),
      air,
    );

    const middle = new THREE.Vector3(-1, 0.5, -9);
    this.sunCamera.position.copy(middle).addScaledVector(shared.uSun.value, 62);
    this.sunCamera.lookAt(middle);
    this.sunCamera.layers.set(1);
    this.sunCamera.updateMatrixWorld();
    this.sunCamera.updateProjectionMatrix();
    shared.uShadeFrom.value.multiplyMatrices(this.sunCamera.projectionMatrix, this.sunCamera.matrixWorldInverse);

    this.makeShots();
    this.follower = new Follower(this.keys[0]!.shot);
    this.setBlocks([]);
    this.listen();
    this.resize();
    await this.renderer.compileAsync(scene, this.camera);
  }

  // --- the camera ------------------------------------------------------------------------------

  /** In front of a block, turned by `side` radians. */
  private close(slot: number, far: number, high: number, side = 0, look = 0.62): Shot {
    const { position, turn } = this.field.places[slot]!;
    const size = this.field.view(slot)?.size ?? 1.1;
    const a = turn + side;
    return {
      at: new THREE.Vector3(position.x + Math.sin(a) * far, position.y + high, position.z + Math.cos(a) * far),
      to: new THREE.Vector3(position.x, position.y + look * size, position.z),
      fov: 33,
      shift: 0,
    };
  }

  private makeShots() {
    this.field.setStaged(KEPT, STAGED[KEPT]!);
    this.field.setStaged(BROKEN, STAGED[BROKEN]!);
    const shifted = (s: Shot, shift: number, fov = s.fov) => ({ ...s, shift, fov });
    this.wellShot = shot([3.2, 4.8, 7.85], [2.56, -0.4, 5.87], 32, 0.32);
    this.keys = [
      { t: 0, shot: shot([-0.35, 2.5, 16.1], [0.25, 3.62, -4.0], 35) },
      { t: 0.92, shot: shifted(this.close(KEPT, 3.75, 0.98, 0.10), 0.40) },
      { t: 1.4, shot: shifted(this.close(KEPT, 3.35, 0.86, -0.12), 0.40) },
      { t: 1.98, shot: shot([-6.9, 1.62, 7.6], [-0.9, 0.42, 3.3], 37, 0.06) },
      { t: 2.36, shot: shot([-6.1, 1.42, 7.8], [-0.3, 0.40, 3.7], 37, 0.06) },
      { t: 2.95, shot: shifted(this.close(KEPT, 4.15, 0.80, 0.34), -0.40) },
      { t: 3.5, shot: shifted(this.close(KEPT, 3.85, 0.94, 0.16), -0.40) },
      { t: 3.96, shot: shifted(this.close(BROKEN, 4.35, 1.05, 0.22), 0.38) },
      { t: 4.26, shot: shifted(this.close(BROKEN, 4.65, 1.25, 0.12), 0.38) },
      // ahead of the rush, looking back at it
      { t: 4.5, shot: shot([4.55, 1.75, 3.75], [0.9, 0.15, 1.35], 40, 0.12) },
      { t: 4.74, shot: shot([4.75, 2.65, 7.05], [1.7, -0.15, 4.35], 38, 0.2) },
      { t: 5.0, shot: this.wellShot },
      { t: 5.45, shot: shot([3.05, 4.45, 7.9], [2.56, -0.5, 5.87], 31, 0.32) },
      { t: 6, shot: shot([-0.35, 1.30, 12.6], [0.75, 2.75, -4.0], 35) },
    ];
  }

  /** A view of a block in which as little as possible stands in the way. */
  private freeView(slot: number): Shot {
    const { places } = this.field;
    const size = this.field.view(slot)?.size ?? 1;
    const key = `${slot} ${size} ${this.crowd}`;
    if (this.best.key === key) return this.best.shot;
    const middle = places[slot]!.position;
    const others = places.flatMap((place, other) => {
      const view = other === slot ? null : this.field.view(other);
      return view ? [{ x: place.position.x, z: place.position.z, wide: 0.70 * view.size, tall: view.state === 'frozen' ? 1 : 0.6 }] : [];
    });
    let most = -Infinity;
    for (const side of [0, 0.2, -0.2, 0.4, -0.4, 0.62, -0.62, 0.85, -0.85]) {
      const view = this.close(slot, 2.55 + 1.05 * size, 0.72 + 0.34 * size, side);
      const dx = middle.x - view.at.x;
      const dz = middle.z - view.at.z;
      let hidden = 0;
      for (const other of others) {
        // where the other one stands, seen from the camera: how far away, and how far off the middle
        const ox = other.x - view.at.x;
        const oz = other.z - view.at.z;
        const long = Math.hypot(dx, dz);
        const ahead = (ox * dx + oz * dz) / long;
        const off = Math.abs(ox * dz - oz * dx) / long;
        if (ahead < 0.2 || ahead > long - 0.2) continue;
        const reach = (off - other.wide) / ahead;
        // the block itself fills about 0.2 to each side, the free part of the picture about 0.45
        if (reach < 0.45) hidden += other.tall * (reach < 0.2 ? 1.6 + (0.2 - reach) * 4 : (0.45 - reach) * 3) * (1.6 - ahead / long);
      }
      const score = -hidden - Math.abs(side) * 0.55;
      if (score > most) {
        most = score;
        this.best = { key, shot: view };
      }
    }
    return this.best.shot;
  }

  // --- what the page tells the stage -------------------------------------------------------------

  setBlocks(blocks: StageBlock[]) {
    this.field.set(blocks);
    this.crowd = blocks.map((b) => `${b.number}${b.state}`).join();
    const sources = [...blocks.filter((b) => b.state === 'frozen' && b.earning).map((b) => this.field.slotOf(b.number)), KEPT];
    this.threads.set(
      sources.map((slot) => {
        const { position, turn } = this.field.places[slot]!;
        return { x: position.x, z: position.z, turn, size: this.field.view(slot)?.size ?? 1, seed: (slot * 0.618034) % 1 };
      }),
      this.stream,
      this.ground,
    );
    this.shadeStale = true;
  }

  placeOf(number: number) {
    return this.field.slotOf(number);
  }

  /** Share of the well that is full, 0 to 1. */
  setLevel(share: number, now = false) {
    this.level.goal = clamp(share, 0, 1);
    if (now) this.level.now = this.level.goal;
  }

  setScroll(at: number) {
    this.scrollGoal = at;
  }

  setMode(mode: Mode) {
    if (mode.kind === 'form' && this.mode.kind !== 'form') this.form.shown = 0;
    this.mode = mode;
    this.wipe.clear();
  }

  /** The block that is being made: its size, and how far it is from now to its day. */
  setForm(size: number, words: string) {
    this.form.size = size;
    this.formWords = words;
  }

  setWords(words: string) {
    this.blockWords = words;
  }

  /** A picture that is frozen into the block in focus, in place of the sleeping yeti. */
  setPrint(picture: ImageBitmap | null) {
    this.print?.dispose();
    this.print = picture && makePrint(picture);
  }

  /** Plays what just happened on chain. Resolves when the picture has caught up. */
  act(kind: Play['kind'], number: number) {
    return new Promise<void>((done) => {
      const slot = this.field.slotOf(number);
      const seconds = kind === 'freeze' ? 4.6 : kind === 'thaw' ? 5.4 : 2.2 + this.rushTime(slot) + 3.2;
      this.play?.done();
      this.wipe.clear();
      this.play = { kind, slot, started: this.time, ends: this.time + seconds, done };
    });
  }

  private rushTime(slot: number) {
    const { x, z } = this.field.places[slot]!.position;
    return clamp(((1 - this.stream.nearest(x, z, 1.5)) * this.stream.length) / 5.2, 1.6, 4.2);
  }

  // --- pointer -----------------------------------------------------------------------------------

  private listen() {
    const on = <K extends keyof WindowEventMap>(type: K, run: (event: WindowEventMap[K]) => void) => {
      window.addEventListener(type, run, { passive: true });
      this.off.push(() => window.removeEventListener(type, run));
    };
    on('resize', () => this.resize());
    on('pointermove', (event) => {
      this.pointer.x = (event.clientX / innerWidth) * 2 - 1;
      this.pointer.y = 1 - (event.clientY / innerHeight) * 2;
      this.pointer.inside = true;
      this.pointer.over = event.target === this.canvas;
    });
    const click = () => {
      const pick = this.pick();
      this.onPick(pick && { number: pick.number, staged: this.field.isStaged(pick.slot) });
    };
    this.canvas.addEventListener('click', click);
    this.off.push(() => this.canvas.removeEventListener('click', click));
  }

  private pick() {
    if (!this.pointer.over) return null;
    this.ray.setFromCamera(new THREE.Vector2(this.pointer.x, this.pointer.y), this.camera);
    return this.field.pick(this.ray.ray);
  }

  private point(dt: number, hero: number) {
    this.wipe.step(dt);
    const pick = this.play ? null : this.pick();
    const slot = pick?.slot ?? -1;
    if (pick && slot === hero && pick.local.z > HALF.z * 0.86) {
      this.wipe.touch(pick.local.x / (HALF.x * 2) + 0.5, pick.local.y / (HALF.y * 2) + 0.5);
    } else this.wipe.lift();

    const shown = slot === hero && this.mode.kind !== 'story' ? -1 : slot;
    this.field.hover(shown === hero ? -1 : shown);
    this.canvas.style.cursor = slot >= 0 ? 'pointer' : '';
    if (shown < 0) {
      if (this.hovered >= 0) this.onHover(null);
      this.hovered = -1;
      return;
    }
    this.hovered = shown;
    const top = new THREE.Vector3(0, HALF.y + 0.16, 0).applyMatrix4(this.field.matrix(shown)).project(this.camera);
    this.onHover({
      number: pick!.number,
      staged: this.field.isStaged(shown),
      x: (top.x * 0.5 + 0.5) * innerWidth,
      y: (0.5 - top.y * 0.5) * innerHeight,
    });
  }

  // --- every frame -------------------------------------------------------------------------------

  private direct(dt: number): Act {
    const calm: Act = { slot: KEPT, grow: 1, wake: 0, strain: 0, broken: -1, rush: -1 };
    const { play, mode } = this;
    if (play) {
      const t = this.time - play.started;
      if (this.time > play.ends) {
        this.play = null;
        play.done();
      } else {
        copyInto(this.goal, this.freeView(play.slot));
        if (play.kind === 'freeze') return { ...calm, slot: play.slot, grow: smoothstep(t, 1.1, 4.0) };
        if (play.kind === 'thaw') return { ...calm, slot: play.slot, wake: smoothstep(t, 0.9, 4.6) };
        const { x, z } = this.field.places[play.slot]!.position;
        const from = this.stream.nearest(x, z, 1.5);
        const way = (t - 2.2) / this.rushTime(play.slot);
        if (way > 0.02) {
          const here = lerp(from, 1, Math.min(way, 1));
          const ahead = this.stream.at(here + 3.4 / this.stream.length);
          this.goal.at.set(ahead.x + 0.7, ahead.y + 1.7, ahead.z + 0.5);
          this.stream.at(here - 0.4 / this.stream.length, this.goal.to);
          this.goal.fov = 40;
          this.goal.shift = 0;
          if (way > 0.70) copyInto(this.goal, this.wellShot);
          this.goal.shift *= 0.5;
        }
        return { ...calm, slot: play.slot, strain: smoothstep(t, 0.7, 1.55), broken: t - 1.55, rush: way };
      }
    }
    if (mode.kind === 'form') {
      this.form.shown = Math.min(1, this.form.shown + dt / 1.9);
      this.form.now = damp(this.form.now || this.form.size, this.form.size, 5, dt);
      copyInto(this.goal, this.close(KEPT, 3.9, 1.0, 0.10));
      this.goal.shift = -0.36;
      this.field.setStaged(KEPT, { ...STAGED[KEPT]!, size: Math.round(this.form.now * 200) / 200 });
      return { ...calm, grow: smoothstep(this.form.shown, 0.12, 1) };
    }
    if (mode.kind === 'block') {
      const slot = this.field.slot(mode.number);
      if (slot >= 0) {
        copyInto(this.goal, this.freeView(slot));
        this.goal.shift = -0.34;
        const { state } = this.field.view(slot)!;
        return { ...calm, slot, wake: state === 'kept' ? 1 : 0, broken: state === 'cracked' ? 99 : -1 };
      }
    }
    if (mode.kind === 'well') {
      copyInto(this.goal, this.wellShot);
      return calm;
    }

    const s = this.scroll;
    along(this.keys, s, this.goal);
    if (s < SWITCH) return { ...calm, wake: smoothstep(s, WAKES, 3.42) };
    return { ...calm, slot: BROKEN, strain: smoothstep(s, 3.98, BREAKS), broken: (s - BREAKS) * 9, rush: (s - 4.3) / 0.62 };
  }

  private stageStory() {
    if (this.mode.kind === 'form') return;
    const story = this.mode.kind === 'story' && !this.play;
    const woken = story && this.scroll > WAKES;
    const broken = story && this.scroll > BREAKS;
    this.field.setStaged(KEPT, { ...STAGED[KEPT]!, state: woken ? 'kept' : 'frozen' });
    this.field.setStaged(BROKEN, { ...STAGED[BROKEN]!, state: broken ? 'cracked' : 'frozen' });
  }

  private show(act: Act) {
    const { field } = this;
    this.stageStory();
    const cracked = act.broken > 0;
    const awake = act.wake > 0.001;
    field.setHero(act.slot, cracked ? 'cracked' : awake ? 'kept' : 'frozen');
    const u = field.material.uniforms;
    const melt = smoothstep(act.wake, 0.02, 0.72);
    const grow = awake ? 1 - 0.86 * melt : act.grow;
    u.uGrow!.value = grow;
    u.uCrack!.value = cracked ? 0 : act.strain;
    const print = this.mode.kind === 'story' ? null : this.print;
    u.uHero!.value = print ?? (awake ? this.waking : this.sleeping);
    u.uHeroDeep!.value = print ? 0 : 1 - smoothstep(act.wake, 0, 0.12);
    // up from the arms once the ice is out of the way, then a wave every now and then
    let share = smoothstep(act.wake, 0.22, 1);
    if (act.wake >= 1) {
      const turn = (this.time * 0.09) % 1;
      const up = smoothstep(turn, 0.02, 0.12) * (1 - smoothstep(turn, 0.55, 0.68));
      share = lerp(0.44, 0.90 + 0.10 * Math.sin(this.time * 7), up);
    }
    // a print has no legs, it comes down with the ice
    const sink = print ? 0.33 * melt : 0;
    if (awake && !print) HeroYeti.cell(share, u.uHeroCell!.value);
    else u.uHeroCell!.value.set(0, sink / 1.56, 1, 1);

    const place = field.matrix(act.slot);
    const { turn } = field.places[act.slot]!;
    if (cracked) {
      const gone = smoothstep(act.broken, 0.9, 2.3);
      this.yeti.set(place, turn, 0.34, act.broken < 20 ? 1 - gone : 0, gone * 0.25, print);
    } else this.yeti.set(place, turn, share, grow < 0.985 ? 1 : 0, sink, print);
    this.shards.set(place, this.ground, act.broken);
    this.puff.set(new THREE.Vector3().setFromMatrixPosition(place), act.broken);

    let words = '';
    if (!cracked && !awake) {
      if (this.mode.kind === 'form' && !this.play) words = this.formWords;
      else if (this.mode.kind === 'block' && !this.play) words = this.blockWords;
    }
    this.words.write(words);

    const rushing = act.rush > 0 && act.rush < 1.25;
    const from = this.stream.nearest(field.places[act.slot]!.position.x, field.places[act.slot]!.position.z, 1.5);
    const way = lerp(from, 1, clamp(act.rush, 0, 1.25));
    this.stream.setRush(0, way, rushing ? smoothstep(act.rush, 0, 0.12) * (1 - smoothstep(act.rush, 1.0, 1.25)) : 0);
    return { rushing, arrived: act.rush > 0.93 ? Math.exp(-Math.max(act.rush - 1.05, 0) * 3.2) : 0, grow, cracked };
  }

  private drawShade(grow: number, slot: number) {
    const { renderer, scene } = this;
    scene.overrideMaterial = this.depthMaterial;
    const undo = this.field.squash(slot, grow);
    renderer.setRenderTarget(this.shade);
    renderer.clear();
    renderer.render(scene, this.sunCamera);
    undo();
    scene.overrideMaterial = null;
    this.shadeStale = false;
  }

  private lastShade = '';

  private frame = (now: number) => {
    if (!this.running) return;
    requestAnimationFrame(this.frame);
    const real = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(Math.max(real, 0.0001), 0.05);
    this.pace(real);
    this.step(dt);
  };

  /** Moves everything on by `dt` seconds and draws. */
  step(dt: number) {
    this.time += dt;
    this.shared.uTime.value = this.time;
    this.scroll = damp(this.scroll, this.scrollGoal, this.still ? 30 : 5.5, dt);

    const act = this.direct(dt);
    const shown = this.show(act);

    const quick = this.mode.kind === 'story' && !this.play;
    this.follower.step(this.goal, quick ? 0.16 : this.play?.kind === 'crack' ? 0.62 : 0.85, dt);
    this.fly(dt);
    this.place(dt);
    this.field.sort(this.camera.position);
    this.point(dt, act.slot);

    this.splash = damp(this.splash, shown.arrived, shown.arrived > this.splash ? 9 : 1.4, dt);
    const waiting = this.play?.kind === 'crack' && act.rush < 0.96;
    if (!waiting) this.level.now = damp(this.level.now, this.level.goal, 1.3, dt);
    this.water.set(lerp(EMPTY, FULL, this.level.now) + 0.02 * this.splash, this.splash);
    this.plants.set(0.05 + 0.95 * this.level.now);

    const shade = `${act.slot} ${shown.grow.toFixed(2)} ${shown.cracked} ${this.form.now.toFixed(2)} ${this.scroll > WAKES}`;
    if (this.shadeStale || shade !== this.lastShade) {
      this.drawShade(shown.grow, act.slot);
      this.lastShade = shade;
    }
    this.post.render(this.scene, this.camera, this.time, 0);
  }

  private fly(dt: number) {
    const { flight, follower, goal } = this;
    const left = follower.now.at.distanceTo(goal.at);
    if (goal.at.distanceTo(flight.to) > 2) flight.way = left;
    flight.to.copy(goal.at);
    const done = 1 - clamp(left / Math.max(flight.way, 0.01), 0, 1);
    const high = flight.way > 2.5 ? Math.sin(Math.PI * done) * Math.min(flight.way * 0.30, 2.6) : 0;
    flight.high = damp(flight.high, high, 7, dt);
  }

  private place(dt: number) {
    const { camera, follower } = this;
    const { now } = follower;
    const away = now.at.distanceTo(now.to);
    const drift = this.still ? 0 : 1;
    this.sway.x = damp(this.sway.x, this.pointer.inside ? this.pointer.x : 0, 2.6, dt);
    this.sway.y = damp(this.sway.y, this.pointer.inside ? this.pointer.y : 0, 2.6, dt);
    const reach = Math.min(away, 9) * 0.045 * drift;
    const intro = this.still ? 0 : 1 - ease(clamp((this.time - this.born) / 4.2, 0, 1));
    const side = new THREE.Vector3().subVectors(now.to, now.at).cross(new THREE.Vector3(0, 1, 0)).normalize();
    camera.position.copy(now.at)
      .addScaledVector(side, this.sway.x * reach + Math.sin(this.time * 0.21) * 0.035 * drift - intro * 1.5)
      .add(new THREE.Vector3(0, this.sway.y * reach * 0.45 + Math.sin(this.time * 0.17 + 1) * 0.02 * drift + intro * 1.1, intro * 2.6));
    camera.position.y += this.flight.high;
    const floor = this.ground(camera.position.x, camera.position.z) + 0.34;
    camera.position.y = Math.max(camera.position.y, floor);
    camera.lookAt(now.to);

    this.lens(innerWidth / innerHeight, now.shift);
  }

  private lens(aspect: number, shift: number) {
    const { camera } = this;
    // a narrow window still has to see the sides of the valley
    const tall = Math.tan(THREE.MathUtils.degToRad(this.follower.now.fov) / 2);
    camera.fov = THREE.MathUtils.radToDeg(Math.atan(tall * Math.max(1, 1.45 / aspect))) * 2;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -shift * clamp((aspect - 0.9) / 0.7, 0, 1);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
  }

  /** The valley as it looks right now, in any size. */
  photo(width: number, height: number, shift: number) {
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.pixels.value = height;
    this.lens(width / height, shift);
    this.post.render(this.scene, this.camera, this.time, 0);
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    copy.getContext('2d')!.drawImage(this.canvas, 0, 0);
    this.resize();
    this.lens(innerWidth / innerHeight, this.follower.now.shift);
    this.post.render(this.scene, this.camera, this.time, 0);
    return copy;
  }

  /** Fewer pixels when the machine cannot keep up, more again when it can. */
  private pace(real: number) {
    if (real > 0.25) return;
    this.slow = real > 1 / 42 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    this.quick = real < 1 / 56 ? this.quick + 1 : 0;
    const most = Math.min(devicePixelRatio, 1.6);
    if (this.slow > 24 && this.ratio > 0.55) {
      this.ratio = Math.max(0.55, this.ratio * 0.84);
      this.slow = 0;
      this.quick = -900;
      this.resize();
    } else if (this.quick > 420 && this.ratio < most) {
      this.ratio = Math.min(most, this.ratio * 1.12);
      this.quick = -600;
      this.resize();
    }
  }

  private resize() {
    const width = Math.max(2, Math.round(innerWidth * this.ratio));
    const height = Math.max(2, Math.round(innerHeight * this.ratio));
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.pixels.value = height;
  }

  start() {
    this.born = this.time;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
  }

  dispose() {
    this.stop();
    for (const off of this.off) off();
    this.renderer.dispose();
  }
}

const ease = (t: number) => 1 - (1 - t) ** 3;

function copyInto(out: Shot, from: Shot) {
  const s = copyShot(from);
  out.at.copy(s.at);
  out.to.copy(s.to);
  out.fov = s.fov;
  out.shift = s.shift;
}
