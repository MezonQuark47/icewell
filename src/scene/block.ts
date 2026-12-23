import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Half the size of a block before it is scaled. The front looks along +z, the middle is the origin. */
export const HALF = new THREE.Vector3(0.64, 0.68, 0.55);

function random(seed: number) {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
  };
}

/** A block of ice as somebody would saw and hew it: rounded edges, a few flat chips, slightly uneven. */
export function hewnBlock(seed: number) {
  const next = random(seed + 1);
  const box = new THREE.BoxGeometry(HALF.x * 2, HALF.y * 2, HALF.z * 2, 22, 24, 18);
  box.deleteAttribute('uv');
  box.deleteAttribute('normal');
  const geometry = mergeVertices(box, 1e-4);
  const at = geometry.getAttribute('position') as THREE.BufferAttribute;

  const chips: { normal: THREE.Vector3; depth: number }[] = [];
  for (let i = 0; i < 13; i += 1) {
    const normal = new THREE.Vector3(next() * 2 - 1, next() * 2 - 1, next() * 2 - 1);
    if (normal.z > 0.75 || Math.abs(normal.x) + Math.abs(normal.y) < 0.6) normal.z *= 0.2;
    normal.normalize();
    const corner = Math.abs(normal.x) * HALF.x + Math.abs(normal.y) * HALF.y + Math.abs(normal.z) * HALF.z;
    chips.push({ normal, depth: corner * (0.80 + next() * 0.12) });
  }
  const waves = Array.from({ length: 5 }, () => ({
    k: new THREE.Vector3(next() * 9 - 4.5, next() * 9 - 4.5, next() * 9 - 4.5),
    phase: next() * 6.28,
  }));

  const p = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const radius = 0.075;
  for (let i = 0; i < at.count; i += 1) {
    p.fromBufferAttribute(at, i);
    inner.set(
      THREE.MathUtils.clamp(p.x, radius - HALF.x, HALF.x - radius),
      THREE.MathUtils.clamp(p.y, radius - HALF.y, HALF.y - radius),
      THREE.MathUtils.clamp(p.z, radius - HALF.z, HALF.z - radius),
    );
    const out = p.clone().sub(inner).normalize();
    p.copy(inner).addScaledVector(out, radius);
    for (const chip of chips) {
      const over = p.dot(chip.normal) - chip.depth;
      if (over > 0) p.addScaledVector(chip.normal, -over);
    }
    let sway = 0;
    for (const w of waves) sway += Math.sin(p.dot(w.k) + w.phase);
    p.addScaledVector(out, sway * 0.0042);
    at.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** What is left of a broken promise: a low jagged stump. */
export function stump(seed: number) {
  const next = random(seed + 77);
  const geometry = hewnBlock(seed + 5);
  const at = geometry.getAttribute('position') as THREE.BufferAttribute;
  const peaks = Array.from({ length: 9 }, () => ({
    x: (next() * 2 - 1) * HALF.x,
    z: (next() * 2 - 1) * HALF.z,
    h: 0.10 + next() * 0.42,
    lean: new THREE.Vector2(next() - 0.5, next() - 0.5),
  }));
  for (let i = 0; i < at.count; i += 1) {
    const x = at.getX(i);
    const z = at.getZ(i);
    let nearest = 9;
    let limit = 0;
    for (const peak of peaks) {
      const d = Math.hypot(x - peak.x, z - peak.z);
      if (d < nearest) {
        nearest = d;
        limit = peak.h + (x - peak.x) * peak.lean.x + (z - peak.z) * peak.lean.y;
      }
    }
    const share = (at.getY(i) + HALF.y) / (HALF.y * 2);
    at.setY(i, share * Math.max(0.05, limit) * 1.1 - HALF.y);
  }
  geometry.computeVertexNormals();
  return geometry;
}
