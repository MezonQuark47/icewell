import * as THREE from 'three';

const SIZE = 256;

function lattice(period: number, seed: number) {
  const values = new Float32Array(period * period);
  let state = seed * 7919 + 17;
  for (let i = 0; i < values.length; i += 1) {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    values[i] = state / 0x7fffffff;
  }
  return (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) => values[(b % period) * period + (a % period)]!;
    const top = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u;
    const low = at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u;
    return top * (1 - v) + low * v;
  };
}

/** Distance to the border between scattered cells, 0 on the border. Repeats. */
function borders(count: number, seed: number) {
  const points: [number, number][] = [];
  let state = seed;
  const next = () => (state = (Math.imul(state, 48271) + 11) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < count * count; i += 1) points.push([(i % count) + next(), Math.floor(i / count) + next()]);
  return (x: number, y: number) => {
    let first = 9;
    let second = 9;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let j = -1; j <= 1; j += 1) {
      for (let i = -1; i <= 1; i += 1) {
        const a = (cx + i + count) % count;
        const b = (cy + j + count) % count;
        const [px, py] = points[b * count + a]!;
        const dx = px - a + cx + i - x;
        const dy = py - b + cy + j - y;
        const d = Math.hypot(dx, dy);
        if (d < first) {
          second = first;
          first = d;
        } else if (d < second) second = d;
      }
    }
    return second - first;
  };
}

/** One repeating texture for every small surface: slope in rg, height in b, a net of cracks in a. */
export function makeDetail() {
  const octaves = [4, 8, 16, 32, 64].map((period, i) => ({ period, at: lattice(period, 5 + i), weight: 0.56 ** i }));
  const total = octaves.reduce((sum, o) => sum + o.weight, 0);
  const height = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      let h = 0;
      for (const o of octaves) h += o.weight * o.at((x / SIZE) * o.period, (y / SIZE) * o.period);
      height[y * SIZE + x] = h / total;
    }
  }
  const net = borders(7, 31);
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const i = y * SIZE + x;
      const right = height[y * SIZE + ((x + 1) % SIZE)]!;
      const down = height[((y + 1) % SIZE) * SIZE + x]!;
      const h = height[i]!;
      const bend = (h - 0.5) * 0.7;
      const crack = net((x / SIZE) * 7 + bend + 7, (y / SIZE) * 7 + bend + 7);
      pixels[i * 4] = Math.max(0, Math.min(255, 128 + (h - right) * 1500));
      pixels[i * 4 + 1] = Math.max(0, Math.min(255, 128 + (h - down) * 1500));
      pixels[i * 4 + 2] = Math.max(0, Math.min(255, (h - 0.5) * 420 + 128));
      pixels[i * 4 + 3] = Math.min(255, crack * 520);
    }
  }
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
