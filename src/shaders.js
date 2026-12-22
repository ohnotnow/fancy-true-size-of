// Everything the graphics chip runs. One small program per kind of surface.
import * as THREE from 'three';

// Shared by every material: change a value here and the whole planet sees it.
export const shared = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(-0.66, 0.42, 0.76).normalize() }, // over your left shoulder
  uDay: { value: null },
  uNight: { value: null },
  uHeight: { value: null },
  uClouds: { value: null },
  uCloudTurn: { value: new THREE.Matrix3() }, // from the world to the cloud layer
  uWave: { value: new THREE.Vector4(0, 1, 0, 99) }, // where something landed, and how long ago
  uWaveShape: { value: new THREE.Vector3(0, 0.5, 0.2) }, // height, wavelength, and how wide the dent is
  uClear: { value: 0 }, // how thoroughly the clouds have been wafted away
};

const NOISE = /* glsl */ `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 4; i++) { sum += size * noise(p); p = p * 2.03 + 7.1; size *= 0.5; }
    return sum / 0.9375;
  }
`;

// The planet is a waterbed. Everything that sits on it is moved by the same ripple, so nothing
// ever pokes through anything else. Countries are gummies, and can wobble on their own as well.
export const WAVE_SPEED = 1.7; // radians a second
const BENDY = /* glsl */ `
  uniform vec4 uWave, uJelly, uMiddle;
  uniform vec3 uWaveShape;

  float ring(float x) {
    float l = uWaveShape.y;
    return cos(6.2831853 * x / l) * exp(-x * x / (l * l * 1.1));
  }
  float swell(vec3 up) {
    float t = uWave.w;
    if (uWaveShape.x < 0.00001 || t > 8.0) return 0.0;
    float a = acos(clamp(dot(up, uWave.xyz), -1.0, 1.0));
    float front = ${WAVE_SPEED.toFixed(1)} * t;
    // The ring goes right round, meets itself on the far side (boing!), and comes back.
    float gather = 0.55 / sqrt(max(sin(a), 0.12));
    float rings = (ring(a - front) + 0.7 * ring(a - 6.2831853 + front)) * gather * smoothstep(0.0, 0.35, t);
    // Where it landed: a deep dent, then up, then down again, like a trampoline.
    float d = a / uWaveShape.z;
    float dent = -1.5 * exp(-d * d) * sin(8.5 * t) * exp(-1.9 * t);
    return uWaveShape.x * (rings * exp(-0.55 * t) + dent);
  }

  // uJelly: spread, floppiness of the edges, size of its own ripple, how far that has got.
  // uMiddle: the middle of the country, and roughly how wide it is.
  vec3 jelly(vec3 p) {
    if (uMiddle.w <= 0.0) return p;
    float r = length(p);
    vec3 m = uMiddle.xyz;
    float x = min(acos(clamp(dot(p / r, m), -1.0, 1.0)) / uMiddle.w, 1.4);
    vec3 out_ = p - m * dot(p, m);
    p = normalize(p + out_ * uJelly.x) * (1.0 - (1.0 - r) * (1.0 - 2.0 * uJelly.x));
    return p + m * (-uJelly.y * x * x + uJelly.z * cos(5.5 * x - uJelly.w));
  }

  vec3 bend(vec3 p) {
    vec3 world = (modelMatrix * vec4(jelly(p), 1.0)).xyz;
    return world + normalize(world) * swell(normalize(world));
  }

  // Which way is up, once everything has been bent? Feel the ground either side to find out.
  vec3 bentUp(vec3 p, vec3 here) {
    vec3 up = normalize(mat3(modelMatrix) * p);
    float r = length(p);
    vec3 d = p / r;
    vec3 a = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))) * 0.012;
    vec3 b = cross(d, a);
    vec3 n = normalize(cross(bend(normalize(d + a) * r) - here, bend(normalize(d + b) * r) - here));
    return dot(n, up) < 0.0 ? -n : n;
  }
`;

const GLOBE = /* glsl */ `
  uniform float uTime, uClear;
  uniform vec3 uSun;
  uniform vec4 uWave;
  float angleTo(vec3 a, vec3 b) { return acos(clamp(dot(a, b), -1.0, 1.0)); }
  vec2 mapPosition(vec3 d) {
    return vec2(atan(-d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  }
`;

// Each country has one of these, shared by its ground, its sides, its border and its glow.
export const makeJelly = () => ({ uJelly: { value: new THREE.Vector4() }, uMiddle: { value: new THREE.Vector4() } });
const stiff = makeJelly();

const make = (options, own = {}) => new THREE.ShaderMaterial({ ...options, uniforms: { ...shared, ...stiff, ...own } });

// ---------- Ground and sea ----------

const surfaceVertex = /* glsl */ `
  uniform float uWater;
  varying vec3 vLocal, vUp, vWorld, vNormal;
  ${BENDY}
  void main() {
    vLocal = position;
    vUp = normalize(mat3(modelMatrix) * position);
    vWorld = bend(position);
    vNormal = bentUp(position, vWorld);
    // Duck the sea a touch as the ripple passes, because the land above it bends less smoothly.
    vWorld -= vUp * uWater * uWaveShape.x * 0.07 * exp(-0.55 * uWave.w);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const surfaceFragment = /* glsl */ `
  uniform mat4 modelMatrix;
  uniform sampler2D uDay, uNight, uHeight, uClouds;
  uniform mat3 uCloudTurn;
  uniform float uWater, uGloss, uHover;
  varying vec3 vLocal, vUp, vWorld, vNormal;
  ${NOISE}
  ${GLOBE}
  void main() {
    vec3 d = normalize(vLocal);
    vec3 up = normalize(vUp);
    vec3 bent = normalize(vNormal);
    vec3 eye = normalize(cameraPosition - vWorld);

    // The map wraps round at the date line. Pick whichever version has no jump in it.
    vec2 uv = mapPosition(d);
    vec2 other = vec2(fract(uv.x + 0.5) - 0.5, uv.y);
    vec2 dx = dFdx(uv), dy = dFdy(uv), ox = dFdx(other), oy = dFdy(other);
    if (abs(dx.x) + abs(dy.x) > abs(ox.x) + abs(oy.x)) { uv = other; dx = ox; dy = oy; }

    vec3 day = textureGrad(uDay, uv, dx, dy).rgb;
    float blueness = smoothstep(0.0, 0.03, day.b - day.r);
    day = pow(max(day, 0.0), vec3(0.8)) * 1.2;
    day = max(mix(vec3(dot(day, vec3(0.3, 0.6, 0.1))), day, 1.3), 0.0);
    day *= 1.0 - 0.56 * smoothstep(0.15, 0.95, dot(day, vec3(0.333))); // so snow and sand keep their detail

    // Hills and mountains catch the light.
    vec2 texel = vec2(1.0 / 2700.0, 0.0);
    float east = textureGrad(uHeight, uv + texel, dx, dy).r - textureGrad(uHeight, uv - texel, dx, dy).r;
    float north = textureGrad(uHeight, uv + texel.yx * 2.0, dx, dy).r - textureGrad(uHeight, uv - texel.yx * 2.0, dx, dy).r;
    vec3 e = normalize(vec3(d.z, 0.0, -d.x) + 1e-5);
    vec3 slope = (east * e + north * cross(d, e)) * 2.6 * (1.0 - uWater);
    vec3 bumpy = normalize(bent - mat3(modelMatrix) * slope);

    float sunHeight = dot(up, uSun);
    float daylight = smoothstep(-0.1, 0.3, sunHeight);
    vec3 cloudUv = uCloudTurn * up;
    float shade = 1.0 - 0.45 * smoothstep(0.54, 0.84, texture2D(uClouds, mapPosition(cloudUv)).r) * (1.0 - uClear);
    vec3 light = vec3(1.75, 1.66, 1.5) * max(0.16 + 0.95 * dot(bumpy, uSun), 0.0) * daylight * shade;
    vec3 colour = day * (vec3(0.018, 0.026, 0.05) + light);

    if (uWater > 0.5) {
      float chop = noise(d * 260.0 + uTime * 0.4) - 0.5;
      vec3 wavy = normalize(bent + chop * 0.05 * e);
      float glint = pow(max(dot(normalize(uSun + eye), wavy), 0.0), 240.0);
      colour += blueness * daylight * (vec3(0.0, 0.014, 0.04) + glint * vec3(1.0, 0.85, 0.6) * 0.6 * shade);
    }

    // Cities come on as the sun goes down.
    vec3 lamp = textureGrad(uNight, uv, dx, dy).rgb;
    colour += vec3(1.0, 0.62, 0.26) * smoothstep(0.004, 0.16, lamp.r - 0.75 * lamp.b) * 2.6 * (1.0 - daylight);

    // Shiny when it's wobbling, like something out of a paper bag.
    float wobbling = clamp(length(bent - up) * 5.0, 0.0, 1.0);
    float shine = max(uGloss, wobbling * 0.6);
    vec3 half_ = normalize(uSun + eye);
    float gleam = pow(max(dot(half_, bent), 0.0), 38.0) * 0.3 + pow(max(dot(half_, bent), 0.0), 220.0) * 0.6;
    colour += shine * gleam * daylight * vec3(1.0, 0.97, 0.92);
    // Exaggerate the light and shade on the ripples, so you can see them coming.
    colour *= clamp(1.0 + 1.5 * (dot(bent, uSun) - sunHeight), 0.35, 2.2);
    colour *= 1.0 + 0.25 * shine * (dot(colour, vec3(0.33)) < 0.6 ? 1.0 : 0.0);

    colour *= 1.0 + 0.45 * uHover;
    float haze = pow(1.0 - max(dot(up, eye), 0.0), 3.0);
    colour = mix(colour, vec3(0.22, 0.5, 1.0) * daylight, haze * 0.6);
    gl_FragColor = vec4(colour, 1.0);
  }
`;

export const groundMaterial = (jelly) => make(
  { vertexShader: surfaceVertex, fragmentShader: surfaceFragment },
  { ...jelly, uWater: { value: 0 }, uGloss: { value: 0 }, uHover: { value: 0 } },
);

// The sea leaves gaps wherever a country has been pulled out (see holeMaterial).
export const seaMaterial = () => make(
  { vertexShader: surfaceVertex, fragmentShader: surfaceFragment, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc },
  { uWater: { value: 1 }, uGloss: { value: 0 }, uHover: { value: 0 } },
);

// One flat colour, for borders, shadows and the like.
const flatVertex = /* glsl */ `
  ${BENDY}
  void main() { gl_Position = projectionMatrix * viewMatrix * vec4(bend(position), 1.0); }
`;
export const flatMaterial = (colour, opacity, jelly) => make({
  transparent: true,
  depthWrite: false,
  vertexShader: flatVertex,
  fragmentShader: 'uniform vec3 uColour; uniform float uOpacity; void main() { gl_FragColor = vec4(uColour, uOpacity); }',
}, { ...jelly, uColour: { value: new THREE.Color(colour) }, uOpacity: { value: opacity } });

// Draws nothing. It only marks where the sea mustn't go.
export const holeMaterial = make({
  colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp,
  vertexShader: flatVertex,
  fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
});
export const nothing = new THREE.MeshBasicMaterial({ visible: false });

// ---------- Soil: the sides of a slab, and the hole it leaves ----------

export const soilMaterial = (jelly) => make({
  side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    attribute float depth;
    varying float vDepth;
    varying vec3 vLocal, vWorld;
    ${BENDY}
    void main() {
      vDepth = depth;
      vLocal = position;
      vWorld = bend(position);
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying float vDepth;
    varying vec3 vLocal, vWorld;
    ${NOISE}
    ${GLOBE}
    void main() {
      vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      vec3 eye = normalize(cameraPosition - vWorld);
      if (dot(normal, eye) < 0.0) normal = -normal;
      // The floor of the hole is lumpy earth, not flat triangles.
      vec3 up = normalize(vWorld);
      vec3 lumpy = normalize(up + 1.5 * (vec3(noise(vLocal * 60.0), noise(vLocal * 60.0 + 9.0), noise(vLocal * 60.0 + 21.0)) - 0.5));
      normal = mix(normal, dot(lumpy, eye) < 0.0 ? -lumpy : lumpy, smoothstep(0.93, 0.99, vDepth));
      float crumbs = fbm(vLocal * 130.0);
      float lumps = fbm(vLocal * 34.0);
      float deep = vDepth + 0.22 * (lumps - 0.5);
      // Grass, then good dark soil, then clay.
      vec3 soil = mix(vec3(0.12, 0.055, 0.024), vec3(0.2, 0.09, 0.038), smoothstep(0.35, 0.85, deep));
      soil = mix(vec3(0.13, 0.27, 0.04), soil, smoothstep(0.04, 0.13, vDepth + 0.1 * (crumbs - 0.5)));
      soil *= 0.55 + 0.9 * crumbs;
      // A scattering of pebbles.
      float pebble = smoothstep(0.84, 0.88, noise(vLocal * 110.0)) * smoothstep(0.2, 0.35, vDepth);
      soil = mix(soil, vec3(0.42, 0.37, 0.31) * (0.7 + 0.5 * crumbs), pebble);
      float sunlit = smoothstep(-0.25, 0.35, dot(normalize(vWorld), uSun));
      gl_FragColor = vec4(soil * (0.1 + sunlit * (0.55 + 1.3 * max(dot(normal, uSun), 0.0))), 1.0);
    }
  `,
}, { ...jelly });

// ---------- Glowing borders ----------

export const glowMaterial = (jelly) => make({
  side: THREE.DoubleSide,
  transparent: true,
  depthWrite: false,
  // Covers what's below as well as glowing, so it still shows up on snow.
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: /* glsl */ `
    attribute float along, side;
    varying float vAlong, vSide;
    varying vec3 vLocal;
    ${BENDY}
    void main() {
      vAlong = along;
      vSide = side;
      vLocal = position;
      gl_Position = projectionMatrix * viewMatrix * vec4(bend(position), 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uColour;
    uniform float uGlow, uProgress, uJagged;
    varying float vAlong, vSide;
    varying vec3 vLocal;
    ${NOISE}
    ${GLOBE}
    void main() {
      // Starts at one point on the border and races round both ways.
      float reached = 1.0 - smoothstep(uProgress - 0.04, uProgress, abs(vAlong - 0.5) * 2.0);
      float s = vSide + uJagged * (noise(vLocal * 210.0) - 0.5) * 1.1;
      float line = exp(-s * s * 34.0) + 0.16 * exp(-s * s * 4.0);
      line *= 1.0 - smoothstep(0.7, 1.0, abs(vSide));
      float flicker = 1.0 - 0.3 * uJagged * noise(vec3(vLocal * 30.0) + uTime * 5.0);
      float strength = line * uGlow * reached * flicker;
      // A soft dark edge either side, so it stands out on pale ground too.
      float edge = 0.6 * exp(-s * s * 7.0) * (1.0 - smoothstep(0.7, 1.0, abs(vSide))) * reached * min(uGlow, 1.0);
      gl_FragColor = vec4(uColour * strength, clamp(strength * 1.3 + edge, 0.0, 1.0));
    }
  `,
}, { ...jelly, uColour: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 0 }, uProgress: { value: 2 }, uJagged: { value: 0 } });

// ---------- Air, clouds and space ----------

const plainVertex = /* glsl */ `
  varying vec3 vLocal, vWorld;
  void main() {
    vLocal = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const AIR_EDGE = 1.3;
export const airMaterial = () => make({
  side: THREE.BackSide,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: plainVertex,
  fragmentShader: /* glsl */ `
    varying vec3 vLocal, vWorld;
    ${GLOBE}
    void main() {
      // How close to the ground does this line of sight get?
      vec3 ray = normalize(vWorld - cameraPosition);
      vec3 nearest = cameraPosition - ray * dot(cameraPosition, ray);
      float height = max(length(nearest) - 1.0, 0.0);
      float sunlit = smoothstep(-0.45, 0.55, dot(normalize(nearest), uSun));
      float glow = 0.95 * exp(-height * 55.0) + 0.1 * exp(-height * 13.0);
      glow *= 1.0 - smoothstep(0.15, 0.29, height);
      vec3 colour = mix(vec3(0.1, 0.32, 1.0), vec3(0.5, 0.8, 1.0), exp(-height * 60.0));
      gl_FragColor = vec4(colour * glow * (0.04 + sunlit), 1.0);
    }
  `,
});

export const cloudMaterial = () => make({
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    varying vec3 vLocal, vWorld;
    ${BENDY}
    void main() {
      vLocal = position;
      vWorld = bend(position);
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uClouds;
    uniform float uThickness;
    varying vec3 vLocal, vWorld;
    ${GLOBE}
    void main() {
      vec3 up = normalize(vWorld);
      vec2 uv = mapPosition(normalize(vLocal));
      vec2 other = vec2(fract(uv.x + 0.5) - 0.5, uv.y);
      vec2 dx = dFdx(uv), dy = dFdy(uv), ox = dFdx(other), oy = dFdy(other);
      if (abs(dx.x) + abs(dy.x) > abs(ox.x) + abs(oy.x)) { uv = other; dx = ox; dy = oy; }
      float cover = smoothstep(0.52, 0.86, textureGrad(uClouds, uv, dx, dy).r);
      // Wafted away by the ripple, then slowly drifting back.
      float front = uWave.w * ${WAVE_SPEED.toFixed(1)};
      float inside = 1.0 - smoothstep(front - 0.25, front, angleTo(up, uWave.xyz));
      cover *= 1.0 - inside * uClear;
      float sunHeight = dot(up, uSun);
      vec3 colour = mix(vec3(0.02, 0.03, 0.05), vec3(0.8, 0.79, 0.78), smoothstep(-0.12, 0.6, sunHeight));
      gl_FragColor = vec4(colour, cover * uThickness);
    }
  `,
}, { uThickness: { value: 0.8 } });

// Paints the clouds once, on to a flat map, when the page loads.
export function paintClouds(renderer) {
  const target = new THREE.WebGLRenderTarget(2048, 1024, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      ${NOISE}
      void main() {
        float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.14159265;
        vec3 d = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
        // Stir the noise with more noise, twice, for swirls. Stretch it east to west, like real weather.
        vec3 p = d * vec3(2.6, 4.6, 2.6);
        vec3 stir = vec3(fbm(p + 3.1), fbm(p + 11.7), fbm(p + 23.4)) - 0.5;
        vec3 more = vec3(fbm(p * 2.2 + stir * 3.0 + 5.0), fbm(p * 2.2 + stir * 3.0 + 17.0), fbm(p * 2.2 + stir * 3.0 + 31.0)) - 0.5;
        float wisps = fbm(d * 9.0 + stir * 5.0 + more * 3.5);
        float fine = fbm(d * 38.0 + more * 9.0);
        // Cloudy at the equator and in the stormy latitudes, clear over the deserts.
        float belts = 0.09 * cos(lat * 6.0) + 0.05 * smoothstep(0.6, 1.1, abs(lat));
        float cover = wisps * 0.72 + fine * 0.28 + stir.x * 0.35 + belts;
        gl_FragColor = vec4(vec3(cover), 1.0);
      }
    `,
  }));
  const scene = new THREE.Scene().add(quad);
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  return target.texture;
}

export const spaceMaterial = () => make({
  side: THREE.BackSide,
  depthWrite: false,
  vertexShader: plainVertex,
  fragmentShader: /* glsl */ `
    varying vec3 vLocal, vWorld;
    ${NOISE}
    void main() {
      vec3 d = normalize(vLocal);
      float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.8, 0.45))) * 2.4, 2.0));
      float gas = fbm(d * 3.2 + 4.0);
      float wisps = max(gas * 1.7 - 0.7, 0.0) * (0.25 + band);
      gl_FragColor = vec4(vec3(0.0015, 0.003, 0.009) + wisps * mix(vec3(0.008, 0.03, 0.085), vec3(0.04, 0.035, 0.08), band * gas), 1.0);
    }
  `,
});

export function makeStars(count = 3500) {
  const positions = [];
  const looks = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.randomDirection();
    if (i % 3 === 0) v.addScaledVector(new THREE.Vector3(0.35, 0.8, 0.45).normalize(), -0.85 * v.dot(new THREE.Vector3(0.35, 0.8, 0.45).normalize())).normalize();
    positions.push(v.x * 11, v.y * 11, v.z * 11);
    const bright = Math.random() ** 7;
    looks.push(1.1 + 2.6 * bright, 0.25 + 1.6 * bright, Math.random());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('look', new THREE.Float32BufferAttribute(looks, 3));
  return new THREE.Points(g, make({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 look;
      uniform float uPixels;
      varying vec3 vColour;
      void main() {
        vColour = mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.85, 0.65), look.z) * look.y;
        gl_PointSize = look.x * 1.7 * uPixels;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColour;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColour * exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r)), 1.0);
      }
    `,
  }, { uPixels: { value: 1 } }));
}

// ---------- Dust, clods, blobs and worms ----------

export const puffMaterial = () => make({
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    attribute vec3 look;   // size, opacity, a random number
    attribute vec3 colour;
    uniform float uScale;
    uniform vec3 uSun;
    varying vec3 vLook;
    varying vec3 vColour;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vec4 view = viewMatrix * world;
      vLook = look;
      vColour = colour * (0.06 + 0.62 * smoothstep(-0.3, 0.6, dot(normalize(world.xyz), uSun)));
      gl_PointSize = look.x * uScale / -view.z;
      gl_Position = projectionMatrix * view;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vLook;
    varying vec3 vColour;
    ${NOISE}
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float lumps = noise(vec3(p * 2.2, vLook.z * 90.0)) * 0.65 + noise(vec3(p * 5.0, vLook.z * 50.0)) * 0.35;
      float shape = 1.0 - smoothstep(0.25, 0.95, length(p) + (lumps - 0.5) * 0.8);
      // Lit from the top left, so a blob looks like a ball of dust.
      float shade = 0.7 + 0.75 * dot(p, vec2(-0.5, -0.6)) + 0.6 * (lumps - 0.5);
      gl_FragColor = vec4(vColour * shade, shape * vLook.y);
    }
  `,
}, { uScale: { value: 1 } });

const instancedVertex = /* glsl */ `
  varying vec3 vWorld, vRound, vTint;
  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vRound = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vTint = instanceColor;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Lumps of soil and turf.
export const clodMaterial = () => make({
  vertexShader: instancedVertex,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld, vRound, vTint;
    ${GLOBE}
    void main() {
      vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      gl_FragColor = vec4(vTint * (0.2 + 1.5 * max(dot(normal, uSun), 0.0)), 1.0);
    }
  `,
});

// Big glossy drops of whatever got splashed.
export const blobMaterial = () => make({
  transparent: true,
  vertexShader: instancedVertex,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld, vRound, vTint;
    ${GLOBE}
    void main() {
      vec3 normal = normalize(vRound);
      vec3 eye = normalize(cameraPosition - vWorld);
      float rim = 1.0 - max(dot(normal, eye), 0.0);
      float shine = pow(max(dot(normalize(uSun + eye), normal), 0.0), 60.0);
      vec3 colour = vTint * (0.35 + 0.8 * max(dot(normal, uSun), 0.0) + 0.7 * rim * rim) + shine * 1.4;
      gl_FragColor = vec4(colour, 0.72 + 0.28 * rim + shine);
    }
  `,
});

// Worms, and roots, which are just worms with no face that can't be bothered.
// `look` is a random number, how wriggly it is, and whether it's a root.
export const wormMaterial = (jelly) => make({
  vertexShader: /* glsl */ `
    attribute vec3 look;
    uniform float uTime;
    varying vec3 vWorld, vRound, vShape;
    varying float vRoot;
    ${BENDY}
    void main() {
      vRoot = look.z;
      vShape = position;
      vec3 p = position;
      p.xz *= mix(1.0, 0.45 * (1.0 - 0.85 * p.y), vRoot);
      float t = uTime * mix(6.0, 1.3, vRoot) + look.x * 40.0;
      p.x += look.y * sin(p.y * 5.0 - t) * p.y * 0.22;
      p.z += look.y * cos(p.y * 4.0 - t * 0.8) * p.y * 0.14;
      vec3 world = bend((instanceMatrix * vec4(p, 1.0)).xyz);
      vWorld = world;
      vRound = normalize(mat3(modelMatrix * instanceMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld, vRound, vShape;
    varying float vRoot;
    ${GLOBE}
    void main() {
      vec3 normal = normalize(vRound);
      vec3 eye = normalize(cameraPosition - vWorld);
      vec3 colour = mix(vec3(0.95, 0.16, 0.2), vec3(0.2, 0.11, 0.05), vRoot);
      if (vRoot < 0.5) {
        colour *= 0.86 + 0.14 * smoothstep(-0.2, 0.5, sin(vShape.y * 60.0)); // rings
        colour = mix(colour, vec3(1.0, 0.34, 0.3), smoothstep(0.03, 0.0, abs(vShape.y - 0.62) - 0.05)); // saddle
      }
      float shine = pow(max(dot(normalize(uSun + eye), normal), 0.0), 40.0) * (1.0 - vRoot);
      colour = colour * (0.35 + 0.9 * max(dot(normal, uSun), 0.0)) + shine * 0.5;
      if (vRoot < 0.5) { // two very surprised eyes, on both sides so that one pair always shows
        vec2 e = vec2(abs(vShape.x) - 0.048, vShape.y - 0.9);
        float r = length(e);
        if (r < 0.042) colour = vec3(1.1);
        if (r < 0.02) colour = vec3(0.01);
      }
      gl_FragColor = vec4(colour, 1.0);
    }
  `,
}, { ...jelly });
