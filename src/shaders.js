// Everything the graphics chip runs. One small program per kind of surface.
import * as THREE from 'three';

export const MAX_SCARS = 6;

// Shared by every material: change a value here and the whole planet sees it.
export const shared = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(-0.66, 0.42, 0.76).normalize() }, // over your left shoulder
  uDay: { value: null },
  uNight: { value: null },
  uHeight: { value: null },
  uClouds: { value: null },
  uCloudTurn: { value: new THREE.Matrix3() }, // from the world to the cloud layer
  uShock: { value: new THREE.Vector4(0, 1, 0, 0) }, // where it started, and how far it's got
  uShockPower: { value: 0 },
  uShockWet: { value: 0 },
  uClear: { value: 0 }, // how thoroughly the clouds have been blown away
  uVeil: { value: 0 }, // dust hiding the sun: the dinosaur-ending bit
  uScars: { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector4(0, 1, 0, 0)) }, // where, and how wide
  uScarInfo: { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector2()) }, // which drop, and how hot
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
  // Bright thin wandering lines, like cracks.
  float cracks(vec3 p, float width) {
    return 1.0 - smoothstep(0.0, width, abs(noise(p) + 0.35 * noise(p * 2.7) - 0.67));
  }
`;

const GLOBE = /* glsl */ `
  uniform float uTime, uShockPower, uShockWet, uVeil, uClear;
  uniform vec3 uSun;
  uniform vec4 uShock;
  float angleTo(vec3 a, vec3 b) { return acos(clamp(dot(a, b), -1.0, 1.0)); }
  vec2 mapPosition(vec3 d) {
    return vec2(atan(-d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  }
  const vec3 MAGMA = vec3(1.0, 0.17, 0.012);
`;

const make = (options, own = {}) => new THREE.ShaderMaterial({ ...options, uniforms: { ...shared, ...own } });

// ---------- Ground and sea ----------

const surfaceVertex = /* glsl */ `
  uniform vec4 uShock;
  uniform float uShockPower, uWater;
  varying vec3 vLocal, vUp, vWorld;
  void main() {
    vLocal = position;
    vUp = normalize(mat3(modelMatrix) * position);
    vec4 world = modelMatrix * vec4(position, 1.0);
    // The sea really does rise as the wave goes by.
    float x = (acos(clamp(dot(vUp, uShock.xyz), -1.0, 1.0)) - uShock.w) / 0.07;
    world.xyz += vUp * uWater * uShockPower * 0.012 * exp(-x * x);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const surfaceFragment = /* glsl */ `
  uniform mat4 modelMatrix;
  uniform sampler2D uDay, uNight, uHeight, uClouds;
  uniform mat3 uCloudTurn;
  uniform vec4 uScars[${MAX_SCARS}];
  uniform vec2 uScarInfo[${MAX_SCARS}];
  uniform float uWater, uBorn, uHover;
  varying vec3 vLocal, vUp, vWorld;
  ${NOISE}
  ${GLOBE}
  void main() {
    vec3 d = normalize(vLocal);
    vec3 up = normalize(vUp);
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
    vec3 bumpy = normalize(up - mat3(modelMatrix) * slope);

    float sunHeight = dot(up, uSun);
    float daylight = smoothstep(-0.1, 0.3, sunHeight);
    vec3 cloudUv = uCloudTurn * up;
    float shade = 1.0 - 0.45 * smoothstep(0.54, 0.84, texture2D(uClouds, mapPosition(cloudUv)).r) * (1.0 - uClear);
    vec3 light = vec3(1.75, 1.66, 1.5) * max(0.16 + 0.95 * dot(bumpy, uSun), 0.0) * daylight * shade;
    vec3 colour = day * (vec3(0.018, 0.026, 0.05) + light);

    if (uWater > 0.5) {
      float chop = noise(d * 260.0 + uTime * 0.4) - 0.5;
      vec3 wavy = normalize(up + chop * 0.05 * e);
      float glint = pow(max(dot(normalize(uSun + eye), wavy), 0.0), 240.0);
      colour += blueness * daylight * (vec3(0.0, 0.014, 0.04) + glint * vec3(1.0, 0.85, 0.6) * 0.6 * shade);
    }

    // Cities come on as the sun goes down.
    vec3 lamp = textureGrad(uNight, uv, dx, dy).rgb;
    colour += vec3(1.0, 0.62, 0.26) * smoothstep(0.004, 0.16, lamp.r - 0.75 * lamp.b) * 2.6 * (1.0 - daylight);

    // Scorched ground around anything that has landed since this got here.
    for (int i = 0; i < ${MAX_SCARS}; i++) {
      if (uWater > 0.5 || uScarInfo[i].x <= uBorn) continue;
      float reach = angleTo(up, uScars[i].xyz) / uScars[i].w;
      if (reach > 1.6) continue;
      float burnt = 1.0 - smoothstep(0.7, 1.25, reach + 0.7 * (fbm(d * 22.0) - 0.5));
      float split = cracks(d * 34.0, 0.05) * burnt;
      colour *= 1.0 - 0.8 * burnt;
      colour *= 1.0 - 0.7 * split;
      colour += MAGMA * (split * 3.2 + burnt * 0.2) * uScarInfo[i].y;
    }

    // The shockwave.
    float behind = angleTo(up, uShock.xyz) - uShock.w;
    float front = exp(-pow(behind / 0.035, 2.0)) + 0.35 * exp(-pow(min(behind, 0.0) / 0.16, 2.0)) * (behind < 0.0 ? 1.0 : 0.0);
    colour += front * uShockPower * mix(vec3(1.5, 0.75, 0.3), vec3(0.6, 0.95, 1.2), max(uShockWet, uWater * 0.7)) * (0.15 + daylight);

    colour *= 1.0 + 0.45 * uHover;
    float haze = pow(1.0 - max(dot(up, eye), 0.0), 3.0);
    vec3 air = mix(vec3(0.22, 0.5, 1.0), vec3(0.9, 0.35, 0.1), uVeil);
    colour = mix(colour, air * daylight, haze * 0.6);
    float grey = dot(colour, vec3(0.3, 0.6, 0.1));
    colour = mix(colour, grey * vec3(1.15, 0.6, 0.32), uVeil * 0.75) * (1.0 - 0.45 * uVeil);
    gl_FragColor = vec4(colour, 1.0);
  }
`;

export const groundMaterial = () => make(
  { vertexShader: surfaceVertex, fragmentShader: surfaceFragment },
  { uWater: { value: 0 }, uBorn: { value: 0 }, uHover: { value: 0 } },
);

// The sea leaves gaps wherever a country has been pulled out (see holeMaterial).
export const seaMaterial = () => make(
  { vertexShader: surfaceVertex, fragmentShader: surfaceFragment, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc },
  { uWater: { value: 1 }, uBorn: { value: 0 }, uHover: { value: 0 } },
);

// Draws nothing. It only marks where the sea mustn't go.
export const holeMaterial = new THREE.MeshBasicMaterial({
  colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp,
});
export const nothing = new THREE.MeshBasicMaterial({ visible: false });

// ---------- Rock: the sides of a slab, and the wound it leaves ----------

export const rockMaterial = ({ pit = false } = {}) => make({
  side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    attribute float depth;
    varying float vDepth;
    varying vec3 vLocal, vWorld;
    void main() {
      vDepth = depth;
      vLocal = position;
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uHeat, uPit;
    varying float vDepth;
    varying vec3 vLocal, vWorld;
    ${NOISE}
    ${GLOBE}
    void main() {
      vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      vec3 eye = normalize(cameraPosition - vWorld);
      if (dot(normal, eye) < 0.0) normal = -normal;
      float grain = fbm(vLocal * 70.0);
      float layers = 0.5 + 0.5 * sin(vDepth * 26.0 + grain * 7.0);
      vec3 rock = mix(vec3(0.16, 0.085, 0.04), mix(vec3(0.3, 0.19, 0.12), vec3(0.17, 0.13, 0.115), layers), smoothstep(0.05, 0.3, vDepth));
      rock *= 0.55 + 0.9 * grain;
      vec3 colour = rock * (0.12 + 1.5 * max(dot(normal, uSun), 0.0) + 0.25 * max(dot(normal, eye), 0.0));

      float deep = smoothstep(0.25, 1.0, vDepth + 0.4 * (grain - 0.5));
      float seams = cracks(vLocal * 38.0, 0.09);
      if (uPit > 0.5) {
        float flow = fbm(vLocal * 26.0 + vec3(0.0, uTime * 0.12, uTime * 0.07));
        // Dark crust, split by rivers of lava.
        float river = 1.0 - smoothstep(0.0, 0.05 + 0.09 * uHeat, abs(flow - 0.5));
        colour *= 0.6;
        colour += MAGMA * deep * uHeat * 0.5;
        if (vDepth > 0.985) colour = vec3(0.03, 0.013, 0.009) * (0.5 + grain) + MAGMA * (0.12 * uHeat + river * (0.5 + 2.2 * uHeat)) + vec3(0.6, 0.35, 0.05) * river * river * uHeat;
      } else {
        colour += MAGMA * uHeat * deep * (seams * 2.6 + 0.35);
      }
      gl_FragColor = vec4(colour, 1.0);
    }
  `,
}, { uHeat: { value: 0 }, uPit: { value: pit ? 1 : 0 } });

// ---------- Glowing borders ----------

export const glowMaterial = () => make({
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
    void main() {
      vAlong = along;
      vSide = side;
      vLocal = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
}, { uColour: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 0 }, uProgress: { value: 2 }, uJagged: { value: 0 } });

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
      colour = mix(colour, vec3(1.0, 0.36, 0.08), uVeil);
      gl_FragColor = vec4(colour * glow * (0.04 + sunlit), 1.0);
    }
  `,
});

export const cloudMaterial = () => make({
  transparent: true,
  depthWrite: false,
  vertexShader: plainVertex,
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
      // Blown away by the shockwave, then slowly drifting back.
      float inside = 1.0 - smoothstep(uShock.w - 0.12, uShock.w, angleTo(up, uShock.xyz));
      cover *= 1.0 - inside * uClear;
      float sunHeight = dot(up, uSun);
      vec3 colour = mix(vec3(0.02, 0.03, 0.05), vec3(0.8, 0.79, 0.78), smoothstep(-0.12, 0.6, sunHeight));
      colour = mix(colour, colour * vec3(0.85, 0.4, 0.18), uVeil);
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

// ---------- Dust, rocks and the flash ----------

export const puffMaterial = () => make({
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    attribute vec4 look;   // size, opacity, heat, a random number
    attribute vec3 colour;
    uniform float uScale;
    uniform vec3 uSun;
    varying vec4 vLook;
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
    varying vec4 vLook;
    varying vec3 vColour;
    ${NOISE}
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float lumps = noise(vec3(p * 2.2, vLook.w * 90.0)) * 0.65 + noise(vec3(p * 5.0, vLook.w * 50.0)) * 0.35;
      float shape = 1.0 - smoothstep(0.25, 0.95, length(p) + (lumps - 0.5) * 0.8);
      // Lit from the top left, so a blob looks like a ball of dust.
      float shade = 0.7 + 0.75 * dot(p, vec2(-0.5, -0.6)) + 0.6 * (lumps - 0.5);
      vec3 colour = vColour * shade + vec3(1.0, 0.2, 0.02) * vLook.z * 1.5 * (0.3 + lumps);
      gl_FragColor = vec4(colour, shape * vLook.y);
    }
  `,
}, { uScale: { value: 1 } });

export const pebbleMaterial = () => make({
  vertexShader: /* glsl */ `
    attribute float heat;
    varying float vHeat;
    varying vec3 vWorld;
    void main() {
      vHeat = heat;
      vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: /* glsl */ `
    varying float vHeat;
    varying vec3 vWorld;
    ${GLOBE}
    void main() {
      vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      vec3 colour = vec3(0.27, 0.18, 0.12) * (0.12 + 1.5 * max(dot(normal, uSun), 0.0));
      gl_FragColor = vec4(colour + MAGMA * vHeat * 2.5, 1.0);
    }
  `,
});

export const flashMaterial = () => make({
  transparent: true,
  depthWrite: false,
  depthTest: false,
  blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform float uGlow;
    uniform vec3 uColour;
    varying vec2 vUv;
    void main() {
      float r = length(vUv);
      float glow = (exp(-r * r * 9.0) + 0.5 * exp(-r * r * 55.0)) * (1.0 - smoothstep(0.7, 1.0, r));
      gl_FragColor = vec4(uColour * glow * uGlow, 1.0);
    }
  `,
}, { uGlow: { value: 0 }, uColour: { value: new THREE.Color(1, 0.6, 0.3) } });
