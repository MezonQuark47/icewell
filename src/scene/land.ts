import * as THREE from 'three';
import type { Valley } from './files.ts';
import { COMMON, type Shared } from './shared.ts';

const WORLD_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export function makeSky(shared: Shared, map: THREE.Texture) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uMap: { value: map } },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        vec4 clip = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uMap;
      varying vec3 vDirection;

      vec2 lattice(vec2 p) {
        float a = hash(p) * 6.2831853;
        return vec2(cos(a), sin(a));
      }
      float noise2(vec2 p) {
        vec2 i = floor(p), f = p - i;
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float a = dot(lattice(i), f), b = dot(lattice(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
        float c = dot(lattice(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), d = dot(lattice(i + 1.0), f - 1.0);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.5;
      }
      float clouds(vec2 p) {
        float sum = 0.0, size = 0.52;
        for (int i = 0; i < 5; i++) {
          sum += noise2(p) * size;
          p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3;
          size *= 0.5;
        }
        return sum;
      }
      vec3 step6(float x, vec4 at, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, vec3 f) {
        if (x < at.x) return mix(a, b, x / at.x);
        if (x < at.y) return mix(b, c, (x - at.x) / (at.y - at.x));
        if (x < at.z) return mix(c, d, (x - at.y) / (at.z - at.y));
        if (x < at.w) return mix(d, e, (x - at.z) / (at.w - at.z));
        return mix(e, f, (x - at.w) / (1.0 - at.w));
      }

      // The same sunset that lights the valley, see sky() in art/land.py.
      vec3 openSky(vec3 d) {
        float up = clamp(d.y, 0.0, 1.0);
        float toward = clamp(dot(normalize(d.xz), normalize(uSun.xz)), -1.0, 1.0) * 0.5 + 0.5;
        vec3 cold = step6(up, vec4(0.05, 0.14, 0.34, 0.70), vec3(0.265, 0.335, 0.430), vec3(0.270, 0.355, 0.470),
          vec3(0.155, 0.285, 0.420), vec3(0.050, 0.150, 0.275), vec3(0.016, 0.062, 0.135), vec3(0.010, 0.040, 0.095));
        vec3 warm = step6(up, vec4(0.05, 0.13, 0.26, 0.50), vec3(1.45, 0.590, 0.225), vec3(1.30, 0.620, 0.285),
          vec3(0.830, 0.545, 0.375), vec3(0.260, 0.375, 0.420), vec3(0.050, 0.165, 0.270), vec3(0.010, 0.040, 0.095));
        float pull = smoothstep(0.32, 1.0, toward);
        vec3 c = mix(cold, warm, pull);
        vec2 q = d.xz / (up + 0.16);
        float streak = clouds(vec2(q.x * 0.55 - q.y * 0.22, -q.y * 1.9 - q.x * 0.5) + uTime * 0.004);
        float cloud = smoothstep(0.02, 0.62, streak + 0.35 * clouds(q * 0.8 + 3.0)) * smoothstep(0.03, 0.12, up) * (1.0 - smoothstep(0.30, 0.95, up));
        vec3 lit = mix(vec3(0.34, 0.41, 0.50), vec3(1.30, 0.62, 0.40), pull);
        c = c * (1.0 - 0.55 * cloud) + lit * 0.55 * cloud * (1.0 - smoothstep(0.0, 0.9, up));
        float g = max(dot(d, uSun), 0.0);
        c += vec3(1.5, 0.75, 0.32) * (0.42 * pow(g, 9.0) + 1.9 * pow(g, 90.0) + 9.0 * smoothstep(0.99955, 0.99985, g));
        return c;
      }

      void main() {
        vec3 d = normalize(vDirection);
        vec3 c = openSky(d);
        // first stars, only where the night already is
        vec2 uv = vec2(0.5 - atan(-d.z, d.x) / 6.2831853, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
        vec2 cell = uv * vec2(900.0, 450.0);
        vec2 at = fract(cell) - 0.5;
        float seed = hash(floor(cell));
        float star = smoothstep(0.32, 0.0, length(at + (seed - 0.5) * 0.5)) * step(0.986, seed);
        star *= 0.55 + 0.45 * sin(uTime * (0.6 + seed * 1.7) + seed * 90.0);
        c += star * vec3(0.55, 0.66, 0.78) * smoothstep(0.16, 0.55, d.y) * smoothstep(0.35, 0.02, dot(c, vec3(0.33)));

        float high = (uv.y - 0.469727) / 0.200195;
        if (high < 1.0) {
          vec4 range = textureLod(uMap, vec2(uv.x, max(high, 0.0)), 0.0);
          c = mix(c, light(range.rgb), high < 0.0 ? 1.0 : range.a);
        }
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

export function makeFloor(shared: Shared, valley: Valley) {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute float snow;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying float vSnow;
      void main() {
        vUv = uv;
        vSnow = snow;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uShade;
      uniform mat4 uShadeFrom;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying float vSnow;

      float shade(vec3 world) {
        vec4 p = uShadeFrom * vec4(world, 1.0);
        vec3 at = p.xyz / p.w * 0.5 + 0.5;
        if (any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)))) return 0.0;
        float dark = 0.0;
        float turn = hash(gl_FragCoord.xy) * 6.2831853;
        for (int i = 0; i < 12; i++) {
          float a = turn + float(i) * 2.399963;
          vec2 o = vec2(cos(a), sin(a)) * sqrt(float(i) + 0.5) * 0.00062;
          dark += step(texture2D(uShade, at.xy + o).r + 0.0001, at.z);
        }
        return dark / 12.0;
      }

      void main() {
        if (distance(vWorld.xz, uWell.xz) < uWell.w) discard;
        vec3 c = light(texture2D(uFloor, vUv).rgb);
        vec3 toEye = cameraPosition - vWorld;
        float reach = length(toEye);
        float near = smoothstep(22.0, 3.0, reach);

        vec4 wide = texture2D(uDetail, vWorld.xz * 0.55);
        vec4 fine = texture2D(uDetail, vWorld.xz * 3.1 + 0.37);
        float grain = (wide.b - 0.5) * 0.45 + (fine.b - 0.5) * 0.75;
        c *= 1.0 + grain * mix(0.95, 0.13, vSnow) * near;
        // clean snow: white in the sun, blue where it only sees the sky
        float bright = smoothstep(0.16, 0.62, dot(c, vec3(0.3, 0.5, 0.2)));
        c = mix(c, c * mix(vec3(0.74, 0.96, 1.26), vec3(1.10, 1.09, 1.10), bright), vSnow);

        // the sun is baked in, so a new shadow may only take away what the sun gave
        float lit = smoothstep(0.10, 0.42, dot(c, vec3(0.4, 0.4, 0.2)));
        float s = shade(vWorld);
        vec3 tint = mix(vec3(0.30, 0.34, 0.42), vec3(0.34, 0.48, 0.66), vSnow);
        c = mix(c, c * tint + vec3(0.006, 0.030, 0.042) * vSnow, s * mix(0.35, 1.0, lit));

        // crystals that catch the sun one after the other while you move
        if (vSnow > 0.5 && reach < 16.0) {
          vec2 cell = vWorld.xz * 120.0;
          vec2 id = floor(cell);
          float seed = hash(id);
          vec3 face = normalize(vec3(hash(id + 7.0) - 0.5, 0.55, hash(id + 13.0) - 0.5));
          float flash = pow(max(dot(reflect(-toEye / reach, face), uSun), 0.0), 90.0);
          float dot_ = smoothstep(0.42, 0.10, length(fract(cell) - 0.5));
          c += flash * dot_ * step(0.55, seed) * vec3(5.0, 3.9, 3.0) * lit * (1.0 - s) * smoothstep(16.0, 5.0, reach);
        }
        gl_FragColor = vec4(haze(c, vWorld), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(valley.floor, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** Ice, stone and bark share one idea: baked light, a bit of grain up close, air in between. */
export function makeBaked(shared: Shared, geometry: THREE.BufferGeometry, map: THREE.Texture, kind: 'ice' | 'stone') {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uMap: { value: map } },
    defines: kind === 'ice' ? { ICE: 1 } : {},
    side: kind === 'ice' ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vWorld;
      // laid on from three sides, so that it does not stretch where the ice is steep
      vec4 crust(vec3 p, vec3 side) {
        return texture2D(uDetail, p.zy) * side.x + texture2D(uDetail, p.xz) * side.y + texture2D(uDetail, p.xy) * side.z;
      }
      void main() {
        vec3 c = light(texture2D(uMap, vUv).rgb);
        float reach = distance(cameraPosition, vWorld);
        #ifdef ICE
          vec3 side = pow(abs(normalize(cross(dFdx(vWorld), dFdy(vWorld)))), vec3(4.0));
          side /= side.x + side.y + side.z;
          vec4 wide = crust(vWorld * 0.085, side);
          vec4 rough = crust(vWorld * 0.33, side);
          vec4 fine = crust(vWorld * 1.3, side);
          c *= 1.04 + (wide.r - 0.5) * 0.9 + (rough.r - 0.5) * 1.5 + (rough.b - 0.5) * 0.5;
          c *= 1.0 + (fine.r - 0.5) * 0.8 * (1.0 - smoothstep(14.0, 46.0, reach));
          float crack = (1.0 - smoothstep(0.0, 0.16, wide.a)) * smoothstep(0.42, 0.62, rough.b);
          crack += 0.45 * (1.0 - smoothstep(0.0, 0.20, rough.a));
          c *= mix(vec3(1.0), vec3(0.62, 0.78, 0.88), crack);
          // old ice swallows red: the darker it is, the deeper the light has been
          float bright = dot(c, vec3(0.3, 0.5, 0.2));
          float deep = 1.0 - smoothstep(0.10, 0.80, bright);
          c *= mix(vec3(1.02, 1.05, 1.08), vec3(0.42, 0.90, 1.28), deep);
          c = mix(c, c * c * 1.75, 0.35 * smoothstep(0.2, 0.9, bright));
          // light wanders inside old ice
          float breath = texture2D(uDetail, vUv * vec2(3.0, 1.0) + uTime * 0.0035).b;
          c += vec3(0.004, 0.030, 0.045) * smoothstep(0.55, 0.9, breath);
        #else
          vec4 fine = texture2D(uDetail, vWorld.xy * 2.3 + vWorld.zz * 1.7);
          c *= 1.0 + (fine.b - 0.5) * 0.55 * smoothstep(14.0, 2.0, reach);
          float flame = 0.93 + 0.07 * sin(uTime * 11.0 + sin(uTime * 7.3) * 2.0);
          float warm = smoothstep(1.6, 0.2, distance(vWorld, uLantern));
          c *= mix(1.0, flame * 1.12, warm);
        #endif
        gl_FragColor = vec4(haze(c, vWorld), 1.0);
      }
    `,
  });
  return new THREE.Mesh(geometry, material);
}

export function makeBark(shared: Shared, geometry: THREE.BufferGeometry) {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec3 vWorld;
      void main() {
        vColor = color;
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec3 vColor;
      varying vec3 vWorld;
      void main() {
        vec3 c = light(vColor);
        c *= 0.75 + 0.5 * texture2D(uDetail, vec2(vWorld.x * 2.0 + vWorld.z * 2.0, vWorld.y * 0.5)).b;
        gl_FragColor = vec4(haze(c, vWorld), 1.0);
      }
    `,
  });
  return new THREE.Mesh(geometry, material);
}

/** The flame, its halo, and the light it leaves in the air. */
export function makeLantern(shared: Shared) {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec3 uLantern;
      varying vec2 vAt;
      void main() {
        vAt = position.xy;
        vec4 view = viewMatrix * vec4(uLantern, 1.0);
        view.xy += position.xy * 0.62;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vAt;
      void main() {
        float flame = 0.88 + 0.12 * sin(uTime * 11.0 + sin(uTime * 7.3) * 2.0);
        vec2 p = vAt * 0.62;
        float core = exp(-dot(p * vec2(2.2, 1.0), p * vec2(2.2, 1.0)) * 900.0);
        float halo = 0.055 / (1.0 + dot(p, p) * 190.0) * smoothstep(1.0, 0.2, length(vAt));
        vec3 c = vec3(1.0, 0.46, 0.13) * (core * 9.0 + halo * 5.0) * flame;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  return mesh;
}
