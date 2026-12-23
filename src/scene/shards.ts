import * as THREE from 'three';
import { HALF } from './block.ts';
import { COMMON, type Shared } from './shared.ts';

const COUNT = 84;

type Piece = { from: THREE.Vector3; speed: THREE.Vector3; axis: THREE.Vector3; spin: number; size: THREE.Vector3; start: THREE.Quaternion };

/** Pieces of a breaking block. The whole flight is a function of `t`, so it can be scrubbed both ways. */
export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private readonly pieces: Piece[] = [];
  private readonly fade = { value: 1 };

  constructor(shared: Shared) {
    const geometry = new THREE.IcosahedronGeometry(1, 0);
    const at = geometry.getAttribute('position') as THREE.BufferAttribute;
    const seen = new Map<string, number>();
    let state = 91;
    const next = () => (state = (Math.imul(state, 48271) + 11) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < at.count; i += 1) {
      const key = `${at.getX(i).toFixed(3)},${at.getY(i).toFixed(3)},${at.getZ(i).toFixed(3)}`;
      if (!seen.has(key)) seen.set(key, 0.62 + next() * 0.62);
      const k = seen.get(key)!;
      at.setXYZ(i, at.getX(i) * k, at.getY(i) * k, at.getZ(i) * k);
    }
    geometry.computeVertexNormals();

    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uFade: this.fade },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        varying vec3 vNormal2;
        varying vec3 vLocal;
        void main() {
          mat4 place = modelMatrix * instanceMatrix;
          vec4 world = place * vec4(position, 1.0);
          vWorld = world.xyz;
          vLocal = position;
          vNormal2 = normalize(mat3(place) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COMMON}
        varying vec3 vWorld;
        varying vec3 vNormal2;
        varying vec3 vLocal;
        void main() {
          vec3 n = normalize(vNormal2);
          vec3 v = normalize(vWorld - cameraPosition);
          vec4 fine = texture2D(uDetail, vLocal.xy * 0.7 + vLocal.z);
          n = normalize(n + vec3(fine.r - 0.5, 0.0, fine.g - 0.5) * 0.5);
          vec3 r = refract(v, n, 0.76);
          vec3 inner = around(vWorld, r, 2.0) * vec3(0.62, 0.90, 0.96);
          float back = pow(max(dot(v, uSun), 0.0), 2.0);
          inner = mix(inner, vec3(0.08, 0.24, 0.31) + SUNLIGHT * (0.16 + 0.5 * back), 0.45);
          float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(-v, n), 0.0), 4.0);
          vec3 m = reflect(v, n);
          vec3 c = mix(inner, around(vWorld, m, 2.0), fresnel);
          c += SUNLIGHT * pow(max(dot(m, uSun), 0.0), 160.0) * 4.0;
          c = mix(c, vec3(0.55, 0.66, 0.76) * (0.35 + 0.65 * max(dot(n, uSun), 0.0)), smoothstep(0.55, 0.85, fine.b) * 0.7);
          gl_FragColor = vec4(haze(c, vWorld), 1.0);
        }
      `,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;

    for (let i = 0; i < COUNT; i += 1) {
      const from = new THREE.Vector3((next() * 2 - 1) * HALF.x, (next() * 1.7 - 0.7) * HALF.y, (next() * 2 - 1) * HALF.z).multiplyScalar(0.86);
      const push = 0.7 + next() * 1.9;
      const speed = new THREE.Vector3(from.x * 1.7, 0.9 + from.y * 1.2 + next() * 1.7, from.z * 1.7 + 0.5).multiplyScalar(push);
      const big = i < 16 ? 0.10 + next() * 0.10 : 0.022 + next() ** 2 * 0.075;
      this.pieces.push({
        from,
        speed,
        axis: new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize(),
        spin: (next() - 0.5) * 13,
        size: new THREE.Vector3(big * (0.7 + next() * 0.7), big * (0.6 + next() * 0.9), big * (0.5 + next() * 0.6)),
        start: new THREE.Quaternion().setFromEuler(new THREE.Euler(next() * 6, next() * 6, next() * 6)),
      });
    }
  }

  /** `seconds` after the break, or a negative number for none. */
  set(place: THREE.Matrix4, ground: (x: number, z: number) => number, seconds: number) {
    this.mesh.visible = seconds > 0 && seconds < 9;
    if (!this.mesh.visible) return;
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3().setFromMatrixScale(place);
    const melt = 1 - THREE.MathUtils.smoothstep(seconds, 4.5, 8.5);
    const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(place));
    this.pieces.forEach((piece, i) => {
      const start = piece.from.clone().applyMatrix4(place);
      const speed = piece.speed.clone().applyQuaternion(rotation);
      const fly = (t: number) => at.copy(start).addScaledVector(speed, t).add(new THREE.Vector3(0, -4.9 * t * t, 0));
      const rest = Math.min(piece.size.x, piece.size.y) * scale.x * 0.55;
      // the time of landing does not change with `seconds`, so nothing jumps while scrubbing
      let land = 0.05;
      while (land < 3 && fly(land).y > ground(at.x, at.z) + rest) land += 0.03;
      const t = Math.min(seconds, land);
      fly(t);
      const slide = Math.min(Math.max(seconds - land, 0), 0.45);
      const ease = slide * (1 - slide / 0.9);
      at.x += speed.x * ease * 0.5;
      at.z += speed.z * ease * 0.5;
      if (seconds >= land) at.y = ground(at.x, at.z) + rest * melt;
      turn.setFromAxisAngle(piece.axis, piece.spin * (t + ease * 0.6)).multiply(piece.start);
      matrix.compose(at, turn, piece.size.clone().multiply(scale).multiplyScalar(Math.max(melt, 0.001)));
      this.mesh.setMatrixAt(i, matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
