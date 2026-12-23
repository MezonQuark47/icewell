import * as THREE from 'three';

type Block = { offset: number; bytes: number };
type Points = Block & { low: number[]; high: number[]; count: number };
type Grid = Points & { columns: number; rows: number };

export type Layout = {
  floor: Grid;
  floorSnow: Block;
  glacier: Grid;
  bark: Points;
  barkLight: Block;
  barkFaces: Block & { count: number };
  leaves: Points;
  grass: Points;
  /** Middle of the stream from the glacier to the well: x, height of the water, z, half width. */
  stream: [number, number, number, number][];
  /** Places for blocks, best ones first: x, height, z, turn. */
  slots: [number, number, number, number][];
  sun: [number, number, number];
  wellAt: [number, number, number];
  wellRadius: number;
  lantern: [number, number, number];
};

type WellHeader = { points: Points; skin: Block; faces: Block & { count: number } };

/** A gzipped file: header length, JSON header, then raw arrays. */
async function unpack<T>(url: string): Promise<{ header: T; data: ArrayBuffer }> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url} did not load (${response.status})`);
  const plain = response.body.pipeThrough(new DecompressionStream('gzip'));
  const whole = await new Response(plain).arrayBuffer();
  const size = new DataView(whole).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(whole, 4, size))) as T;
  return { header, data: whole.slice(4 + size) };
}

function positions(data: ArrayBuffer, at: Points, count: number) {
  const steps = new Uint16Array(data, at.offset, count * 3);
  const out = new Float32Array(count * 3);
  for (let axis = 0; axis < 3; axis += 1) {
    const low = at.low[axis]!;
    const scale = (at.high[axis]! - low) / 65535;
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      value = (value + steps[axis * count + i]!) & 0xffff;
      out[i * 3 + axis] = low + value * scale;
    }
  }
  return out;
}

function running(data: ArrayBuffer, at: Block & { count: number }) {
  const steps = new Int32Array(data, at.offset, at.count);
  const out = new Uint32Array(at.count);
  let value = 0;
  for (let i = 0; i < at.count; i += 1) {
    value += steps[i]!;
    out[i] = value;
  }
  return out;
}

function gridGeometry(data: ArrayBuffer, at: Grid) {
  const { columns, rows } = at;
  const count = columns * rows;
  const uv = new Float32Array(count * 2);
  for (let r = 0, i = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1, i += 2) {
      uv[i] = c / (columns - 1);
      uv[i + 1] = r / (rows - 1);
    }
  }
  const faces = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < columns - 1; c += 1) {
      const a = r * columns + c;
      const e = a + columns + 1;
      faces.set([a, a + 1, e, a, e, a + columns], k);
      k += 6;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions(data, at, count), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(faces, 1));
  return geometry;
}

export async function loadValley(base: string) {
  const [land, stones] = await Promise.all([
    unpack<Layout>(`${base}valley.bin`),
    unpack<WellHeader>(`${base}well.bin`),
  ]);
  const layout = land.header;

  const floor = gridGeometry(land.data, layout.floor);
  const cells = layout.floor.columns * layout.floor.rows;
  floor.setAttribute(
    'snow',
    new THREE.BufferAttribute(new Uint8Array(land.data, layout.floorSnow.offset, cells), 1, true),
  );
  const glacier = gridGeometry(land.data, layout.glacier);

  const bark = new THREE.BufferGeometry();
  bark.setAttribute('position', new THREE.BufferAttribute(positions(land.data, layout.bark, layout.bark.count), 3));
  bark.setAttribute(
    'color',
    new THREE.BufferAttribute(new Uint8Array(land.data, layout.barkLight.offset, layout.bark.count * 3), 3, true),
  );
  const quads = running(land.data, layout.barkFaces);
  const faces = new Uint32Array((quads.length / 4) * 6);
  for (let i = 0, k = 0; i < quads.length; i += 4, k += 6) {
    faces.set([quads[i]!, quads[i + 1]!, quads[i + 2]!, quads[i]!, quads[i + 2]!, quads[i + 3]!], k);
  }
  bark.setIndex(new THREE.BufferAttribute(faces, 1));

  const { points, skin, faces: corner } = stones.header;
  const well = new THREE.BufferGeometry();
  well.setAttribute('position', new THREE.BufferAttribute(positions(stones.data, points, points.count), 3));
  const steps = new Uint16Array(stones.data, skin.offset, points.count * 2);
  const uv = new Uint16Array(points.count * 2);
  for (let axis = 0; axis < 2; axis += 1) {
    let value = 0;
    for (let i = 0; i < points.count; i += 1) {
      value = (value + steps[axis * points.count + i]!) & 0xffff;
      uv[i * 2 + axis] = value;
    }
  }
  well.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  well.setIndex(new THREE.BufferAttribute(running(stones.data, corner), 1));

  return {
    layout,
    floor,
    glacier,
    bark,
    well,
    leaves: positions(land.data, layout.leaves, layout.leaves.count),
    grass: positions(land.data, layout.grass, layout.grass.count),
  };
}

export type Valley = Awaited<ReturnType<typeof loadValley>>;

export async function loadPicture(url: string, options: { mipmaps?: boolean; premultiply?: boolean; wrapS?: boolean } = {}) {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.colorSpace = THREE.NoColorSpace;
  texture.premultiplyAlpha = options.premultiply ?? false;
  texture.generateMipmaps = options.mipmaps ?? true;
  texture.minFilter = texture.generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.anisotropy = texture.generateMipmaps ? 8 : 1;
  if (options.wrapS) texture.wrapS = THREE.RepeatWrapping;
  return texture;
}
