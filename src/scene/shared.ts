import * as THREE from 'three';

/** Uniforms that every material of the valley reads. */
export function makeShared() {
  return {
    uTime: { value: 0 },
    uSky: { value: null as THREE.Texture | null },
    uDetail: { value: null as THREE.Texture | null },
    uFloor: { value: null as THREE.Texture | null },
    uSun: { value: new THREE.Vector3(0.9, 0.25, -0.3).normalize() },
    uShade: { value: null as THREE.Texture | null },
    uShadeFrom: { value: new THREE.Matrix4() },
    uWell: { value: new THREE.Vector4() },
    uLantern: { value: new THREE.Vector3() },
  };
}

export type Shared = ReturnType<typeof makeShared>;

export const COMMON = /* glsl */ `
precision highp float;
uniform float uTime;
uniform sampler2D uSky;
uniform sampler2D uDetail;
uniform sampler2D uFloor;
uniform vec3 uSun;
uniform vec4 uWell;
uniform vec3 uLantern;

const vec3 SUNLIGHT = vec3(1.55, 0.80, 0.38);

// Baked light is stored as sqrt(c / 4).
vec3 light(vec3 t) { return t * t * 4.0; }

vec3 skyAt(vec3 d) {
  vec2 uv = vec2(0.5 - atan(-d.z, d.x) / 6.2831853, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
  return light(textureLod(uSky, uv, 0.0).rgb);
}

// The floor is a grid that is dense near the path, this is the way back from a place to its texture.
vec2 floorUv(vec2 xz) {
  float u = asinh(xz.x * 0.14520476) / 2.3;
  float v = (asinh((3.0 - xz.y) / 9.0) + 1.4922496) / 3.8473633;
  return vec2(u * 0.5 + 0.5, v);
}

vec3 floorAt(vec2 xz, float blur) {
  return light(textureLod(uFloor, clamp(floorUv(xz), 0.0, 1.0), blur).rgb);
}

// What a ray that leaves something at o in direction d ends up seeing.
vec3 around(vec3 o, vec3 d, float blur) {
  vec3 up = skyAt(normalize(vec3(d.x, max(d.y, 0.015), d.z)));
  if (d.y > 0.03) return up;
  float reach = min(max(o.y - 0.15, 0.05) / max(-d.y, 0.012), 26.0);
  return mix(floorAt(o.xz + d.xz * reach, blur + reach * 0.12), up, smoothstep(-0.03, 0.03, d.y));
}

vec3 haze(vec3 c, vec3 world) {
  vec3 v = world - cameraPosition;
  float reach = length(v);
  vec3 d = v / reach;
  vec3 air = skyAt(normalize(vec3(d.x, 0.055, d.z)));
  return mix(air, c, exp(-max(reach - 10.0, 0.0) * 0.0062));
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;
