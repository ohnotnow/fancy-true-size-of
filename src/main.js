import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Effects } from './effects.js';
import * as facts from './facts.js';
import { covers, mapStretch, prepareRing, RAD } from './geo.js';
import { buildCountry, buildRibbon } from './mesh.js';
import { MiniMap } from './minimap.js';
import * as shaders from './shaders.js';
import * as sound from './sound.js';

const MAP_COLOURS = ['#e8998d', '#f2d388', '#a9c99a', '#e6b17e', '#c5a3c9', '#f0e2b6', '#8fc1b5'];
const SEA_LEVEL = 0.9965; // just low enough to give every coast a bit of an edge
const TAP_PIXELS = 8;

const canvas = document.querySelector('#globe');
const nameLabel = document.querySelector('#name');
const announcer = document.querySelector('#announcer');
const mapButton = document.querySelector('#map');
const soundButton = document.querySelector('#sound');
const factLabel = document.querySelector('#fact');
const belowLabel = document.querySelector('#below');
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => calmQuery.matches;
const isPhone = matchMedia('(pointer: coarse)').matches;

// ---------- The scene ----------

const { shared } = shaders;
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 30);

const loader = new THREE.TextureLoader();
async function loadMap(file, colorSpace) {
  const texture = await loader.loadAsync('textures/' + file);
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}
const sharp = !isPhone && renderer.capabilities.maxTextureSize >= 8192;
const [response, day, night, height] = await Promise.all([
  fetch('data/countries.json'),
  loadMap(sharp ? 'day-8k.jpg' : 'day-4k.jpg', THREE.SRGBColorSpace),
  loadMap('night.jpg', THREE.SRGBColorSpace),
  loadMap('height.jpg', THREE.NoColorSpace),
]);
if (!response.ok) throw new Error('Could not load the countries: ' + response.status);
shared.uDay.value = day;
shared.uNight.value = night;
shared.uHeight.value = height;
shared.uClouds.value = shaders.paintClouds(renderer);

const globe = new THREE.Group();
const sea = new THREE.Mesh(new THREE.SphereGeometry(SEA_LEVEL, 256, 128), shaders.seaMaterial());
sea.renderOrder = -1;
const clouds = new THREE.Mesh(new THREE.SphereGeometry(1.014, 128, 64), shaders.cloudMaterial());
clouds.renderOrder = 3;
globe.add(sea, clouds);
const air = new THREE.Mesh(new THREE.SphereGeometry(shaders.AIR_EDGE, 96, 48), shaders.airMaterial());
air.renderOrder = 4;
const sky = new THREE.Group();
const stars = shaders.makeStars();
sky.add(new THREE.Mesh(new THREE.SphereGeometry(12, 32, 16), shaders.spaceMaterial()), stars);
sky.children[0].renderOrder = -9;
stars.renderOrder = -8;
scene.add(globe, air, sky);

const coldRock = shaders.rockMaterial();
const lineMaterial = new THREE.LineBasicMaterial({ color: '#fff', transparent: true, opacity: 0.55, depthWrite: false });
const shadow = new THREE.Mesh(
  new THREE.BufferGeometry(),
  new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.72, depthWrite: false }),
);
// The outline of exactly where it will land. Both go on top of the clouds, so you never lose them.
const landing = new THREE.Mesh(new THREE.BufferGeometry(), shaders.glowMaterial());
landing.material.uniforms.uColour.value.setRGB(1, 0.86, 0.35);
landing.scale.setScalar(1.0005);
landing.renderOrder = 3.4;
shadow.add(landing);
shadow.renderOrder = 3.3;
shadow.visible = false;
globe.add(shadow);

const countries = (await response.json()).map(({ name, colour, people, polygons }) => {
  const prepared = polygons.map((rings) => rings.map(prepareRing));
  const { slab, top, outline, border, area, middle } = buildCountry(prepared);
  const ground = shaders.groundMaterial();
  const mesh = new THREE.Mesh(slab, [ground, coldRock]);
  const lines = new THREE.LineSegments(outline, lineMaterial);
  lines.scale.setScalar(1.0007);
  mesh.add(lines);
  globe.add(mesh);
  const country = {
    name, people, area, mesh, top, border, ground,
    polygons: prepared,
    middle: middle.toArray(),
    css: MAP_COLOURS[colour - 1],
    // 0 to 1, by true size. Russia is 1, Greenland is about a half, Luxembourg barely registers.
    power: Math.min(1, Math.sqrt(area) / 0.648) ** 0.75,
    turn: mesh.quaternion, // how far it has been moved from home
    height: 0,
    level: 0, // later drops sit a whisker higher, so they cover earlier ones
    heat: 0, // fresh from the ground, or fresh from a fall
    moved: false,
    on: [], // what it's sitting on, if it has been dropped on something
    glow: null,
    pit: null,
  };
  return country;
});
const miniMap = new MiniMap(mapButton.querySelector('canvas'), countries, { calm });
const effects = new Effects(scene, globe, { calm });

// The glowing outline: made the first time a country needs one.
function glowOf(country) {
  if (!country.glow) {
    const width = Math.min(0.0085, Math.max(0.003, Math.sqrt(country.area) * 0.05));
    country.glow = new THREE.Mesh(buildRibbon(country.border, width), shaders.glowMaterial());
    country.glow.scale.setScalar(1.0016);
    country.glow.renderOrder = 2;
    country.mesh.add(country.glow);
  }
  return country.glow.material.uniforms;
}

function setGlow(country, colour, strength, { progress = 2, jagged = 0 } = {}) {
  const u = glowOf(country);
  u.uColour.value.setRGB(...colour);
  u.uGlow.value = strength;
  u.uProgress.value = progress;
  u.uJagged.value = jagged;
  country.glow.visible = strength > 0.01;
}

// The wound left behind: a hole cut in the sea, with rock walls and a molten floor.
function digPit(country) {
  if (country.pit) return;
  const hole = new THREE.Mesh(country.top, shaders.holeMaterial);
  hole.renderOrder = -2;
  const rock = new THREE.Mesh(country.mesh.geometry, [shaders.nothing, shaders.rockMaterial({ pit: true })]);
  rock.scale.setScalar(0.9998);
  const rim = new THREE.Mesh(country.glow.geometry, shaders.glowMaterial());
  rim.scale.setScalar(1.001);
  rim.renderOrder = 1;
  const u = rim.material.uniforms;
  u.uColour.value.setRGB(1, 0.2, 0.015);
  u.uJagged.value = 0.8;
  globe.add(hole, rock, rim);
  country.pit = { heat: rock.material[1].uniforms.uHeat, rim: u.uGlow, age: 0 };
}

// ---------- Bloom, so that hot things really glow ----------

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType, samples: 4, stencilBuffer: true,
}));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.5, 1.0));
composer.addPass(new OutputPass());

// ---------- Looking around ----------

const view = { lon: -30, lat: 35, zoom: 1, spinLon: 0, spinLat: 0 };
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const pitch = new THREE.Quaternion();

function aim() {
  globe.quaternion.setFromAxisAngle(Y, -Math.PI / 2 - view.lon * RAD);
  globe.quaternion.premultiply(pitch.setFromAxisAngle(X, view.lat * RAD));
  globe.updateMatrixWorld();
}

function turnBy(lon, lat) {
  // Past a pole the world is upside down, so east and west swap over.
  view.lon -= Math.abs(view.lat) > 90 ? -lon : lon;
  // While carrying something you can go over the top, so it can reach every latitude.
  const limit = held ? 150 : 90;
  view.lat = Math.max(-limit, Math.min(limit, view.lat + lat));
}

function placeCamera() {
  const { clientWidth: w, clientHeight: h } = canvas;
  const wide = w > h;
  camera.aspect = w / h;
  // On a wide screen, scoot the globe left to make room for the map. On a tall one, up.
  camera.setViewOffset(w, h, wide ? w * 0.16 : 0, wide ? 0 : h * 0.12, w, h);
  const halfView = Math.atan(Math.tan((camera.fov / 2) * RAD) * Math.min(1, camera.aspect));
  const fit = 1 / Math.sin(halfView * 0.86);
  camera.position.set(0, 0, 1 + (fit - 1) / view.zoom);
}

// Degrees of turn that keep the ground under your finger.
const degreesPerPixel = () =>
  (2 * Math.tan((camera.fov / 2) * RAD) * (camera.position.z - 1)) / canvas.clientHeight / RAD;

function zoomBy(factor) {
  view.zoom = Math.max(1, Math.min(8, view.zoom * factor));
}

// ---------- Picking up and putting down ----------

let ripping = null; // being torn out
let held = null; // hanging there
let falling = null; // on its way down
let hovered = null;
let hoverTime = 0;
let since = 0; // seconds since the current one of those began
let shake = 0;
let rumbling = 0;
let freeze = 0;
let drops = 0;
let below = null; // what the held country is hanging over
let pile = []; // everything that has been dropped, oldest first
const heldTurn = new THREE.Quaternion(); // where the held country hangs, relative to the screen
const inverse = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const up = new THREE.Vector3();
const lean = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// Finds the spot on the ground, not on whatever is raised above it. Otherwise a small country
// can lift itself out from under the mouse, drop back, lift again...
const ground = new THREE.Sphere(new THREE.Vector3(), 1);
function countryAt(x, y) {
  pointer.set((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2);
  raycaster.setFromCamera(pointer, camera);
  const spot = raycaster.ray.intersectSphere(ground, new THREE.Vector3());
  return spot && topmostAt(globe.worldToLocal(spot));
}

// ---------- What's underneath what ----------

const local = new THREE.Vector3();
const isOver = (c, spot) => covers(c.polygons, local.copy(spot).applyQuaternion(inverse.copy(c.turn).invert()).toArray());

const topmostAt = (spot, except) => countries.reduce(
  (best, c) => (c !== except && (!best || c.level > best.level) && isOver(c, spot) ? c : best), null);

const holeAt = (spot) => countries.find((c) => c.moved && covers(c.polygons, spot.toArray())) ?? null;

const middleOf = (c) => new THREE.Vector3().fromArray(c.middle).applyQuaternion(c.turn);

// Spots spread evenly round the border.
function edgeOf(c, count) {
  const { points, lines } = c.border;
  const gap = Math.max(1, lines.length / count);
  const spots = [];
  for (let i = 0; i < lines.length; i += gap) spots.push(points[lines[Math.floor(i)]].clone().applyQuaternion(c.turn));
  return spots;
}

// Mostly it's whatever the middle is over. If that's the sea, it's whatever most of the rest is over.
function lookBelow(c, thorough = false) {
  const middle = middleOf(c);
  let country = topmostAt(middle, c);
  const hole = country ? null : holeAt(middle);
  let land = 1;
  if (thorough || (!country && !hole)) {
    const spots = edgeOf(c, 14).map((spot) => spot.lerp(middle, 0.35).normalize());
    const found = spots.map((spot) => topmostAt(spot, c));
    land = (found.filter((f, i) => f || holeAt(spots[i])).length + (country || hole ? 1 : 0)) / (spots.length + 1);
    if (!country && !hole && land >= 0.4) {
      const votes = (f) => found.filter((other) => other === f).length;
      country = found.filter(Boolean).reduce((best, f) => (!best || votes(f) > votes(best) ? f : best), null);
    }
  }
  return { country, hole, wet: land < 0.4 };
}

// Everything it touches, so that it can ride up and down with them.
function restingOn(c) {
  const mine = [middleOf(c), ...edgeOf(c, 48)];
  return countries.filter((other) => other !== c && other.level < c.level
    && (mine.some((spot) => isOver(other, spot)) || edgeOf(other, 16).some((spot) => isOver(c, spot))));
}

const centreOfGlobe = () => {
  const { clientWidth: w, clientHeight: h } = canvas;
  return w > h ? [w * 0.34, h / 2] : [w / 2, h * 0.38];
};

const turnOf = ({ turn }) => {
  const e = matrix.makeRotationFromQuaternion(turn).elements;
  return [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
};

const ripSeconds = ({ power }) => (calm() ? 0.2 : 0.6 + 0.6 * power);

function pickUp(country) {
  ripping = country;
  since = 0;
  sound.rumble(country.power, ripSeconds(country));
}

function tearOut(country) {
  ripping = null;
  held = country;
  since = 0;
  if (!country.moved) {
    glowOf(country);
    digPit(country);
    country.mesh.material = [country.ground, shaders.rockMaterial()];
  }
  country.moved = true;
  country.ground.uniforms.uHover.value = 0;
  country.heat = 1;
  heldTurn.multiplyQuaternions(globe.quaternion, country.turn);
  country.on = [];
  pile = pile.filter((c) => c !== country);
  for (const rider of pile) { // anything that was sitting on it drops back down
    if (!rider.on.includes(country)) continue;
    rider.on = rider.on.filter((c) => c !== country);
    rider.height = country.height;
  }
  shadow.geometry = country.top;
  landing.geometry = country.glow.geometry;
  shadow.visible = true;
  factLabel.textContent = '';
  aimedFrom = '';
  effects.tear(country, country.power);
  if (!calm()) shake = 0.35 + 0.65 * country.power;
  sound.tear(country.power);
  miniMap.pickUp(country, turnOf(country));
  announcer.textContent = 'Picked up ' + country.name;
}

// Little ones don't go as high, and nothing flies up your nose when you're zoomed in.
const hangHeight = ({ area }) => (0.15 * (0.35 + 0.65 * Math.min(1, Math.sqrt(area) / 0.1))) / Math.sqrt(view.zoom);

const WIND_UP = 0.24;
const DROP = 0.2;

function letGo() {
  watchBelow(null);
  falling = held;
  held = null;
  since = 0;
  sound.fall(falling.power, WIND_UP + DROP);
}

// Light up whatever we're hanging over, and put its name next to the shadow.
const AIM_GLOW = [0.25, 0.8, 1];
let aimedFrom = '';
let sayWhere = 0;

function watchBelow(next) {
  if (below?.country && below.country !== next?.country) {
    setGlow(below.country, AIM_GLOW, 0);
    below.country.ground.uniforms.uHover.value = 0;
  }
  const words = !next ? '' : next.country?.name ?? (next.hole ? 'The hole where ' + facts.say(next.hole) + ' was' : 'Open sea');
  if (belowLabel.textContent !== words) {
    belowLabel.textContent = words;
    clearTimeout(sayWhere);
    if (words) sayWhere = setTimeout(() => { announcer.textContent = 'Over: ' + words; }, 600);
  }
  belowLabel.hidden = !words;
  below = next;
}

function takeAim(c) {
  const from = [view.lon.toFixed(2), view.lat.toFixed(2)].join();
  if (from !== aimedFrom) watchBelow(lookBelow(c));
  aimedFrom = from;
  if (below.country) {
    setGlow(below.country, AIM_GLOW, 1.1);
    below.country.ground.uniforms.uHover.value = 0.35;
  }
  landing.material.uniforms.uGlow.value = 1.15 + (calm() ? 0 : 0.35 * Math.sin(shared.uTime.value * 5));

  // Hang the name just below the shadow.
  let [x, y] = [0, -Infinity];
  const spots = edgeOf(c, 40);
  for (const spot of spots) {
    spot.multiplyScalar(1.007).applyQuaternion(globe.quaternion).project(camera);
    x += spot.x / spots.length;
    y = Math.max(y, -spot.y);
  }
  const { clientWidth: w, clientHeight: h } = canvas;
  const half = belowLabel.offsetWidth / 2 + 8;
  const left = Math.max(half, Math.min(w - half, ((x + 1) / 2) * w));
  const top = Math.min(h - belowLabel.offsetHeight - 8, ((y + 1) / 2) * h + 10);
  belowLabel.style.transform = 'translate(-50%, 0) translate(' + left.toFixed(1) + 'px, ' + top.toFixed(1) + 'px)';
}

function factAbout(country, { country: under, hole }) {
  if (hole === country) return facts.home(country);
  if (under) return facts.compare(country, under);
  if (hole) return facts.plug(country, hole);
  return facts.splash(country, mapStretch(country.polygons, country.area));
}

function land() {
  const country = falling;
  falling = null;
  const { power } = country;
  const found = lookBelow(country, true);
  const { wet } = found;
  country.height = 0;
  country.level = 0.006 + ++drops * 0.0004;
  country.ground.uniforms.uBorn.value = drops;
  country.heat = 1;
  country.landed = 0;
  country.on = restingOn(country);
  pile.push(country);
  shadow.visible = false;
  effects.impact(country, power, wet, drops);
  if (!calm()) {
    shake = 0.25 + 2.4 * power;
    freeze = 0.03 + 0.09 * power;
  }
  sound.land(power, wet);
  miniMap.plop(power);
  factLabel.textContent = factAbout(country, found);
  announcer.textContent = factLabel.textContent;
}

function tap(x, y) {
  sound.wake();
  if (held) return letGo();
  if (ripping || falling) return;
  const country = countryAt(x, y);
  if (country) pickUp(country);
}

// ---------- Mouse, touch and keyboard ----------

const fingers = new Map();
let travelled = 0;
let mouse = null;
let usingKeys = false;
const keys = new Set();

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (!fingers.size) travelled = 0;
  fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
  if (fingers.size > 1) travelled = Infinity; // a pinch is never a tap
  view.spinLon = view.spinLat = 0;
});

canvas.addEventListener('pointermove', (e) => {
  usingKeys = false;
  mouse = e.pointerType === 'mouse' ? [e.offsetX, e.offsetY] : null;
  const last = fingers.get(e.pointerId);
  if (!last) return;
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const before = fingers.size === 2 ? spread() : 0;
  const [dx, dy] = [e.offsetX - last[0], e.offsetY - last[1]];
  fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
  if (before) return zoomBy(spread() / before);
  if (fingers.size > 1) return;
  travelled += Math.hypot(dx, dy);
  if (travelled < TAP_PIXELS) return;
  const scale = degreesPerPixel();
  turnBy(dx * scale, dy * scale);
  view.spinLon = dx * scale * 60;
  view.spinLat = dy * scale * 60;
  view.movedAt = e.timeStamp;
});

canvas.addEventListener('pointerup', (e) => {
  fingers.delete(e.pointerId);
  if (travelled < TAP_PIXELS) tap(e.offsetX, e.offsetY);
  // Only a flick keeps spinning. Stopping first, then letting go, stays put.
  if (calm() || e.timeStamp - view.movedAt > 60) view.spinLon = view.spinLat = 0;
});
canvas.addEventListener('pointercancel', (e) => fingers.delete(e.pointerId));
canvas.addEventListener('pointerleave', () => { mouse = null; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomBy(Math.exp(-e.deltaY * 0.0015));
}, { passive: false });

canvas.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  usingKeys = true;
  if (e.key.startsWith('Arrow')) keys.add(e.key);
  else if (e.key === '+' || e.key === '=') zoomBy(1.2);
  else if (e.key === '-') zoomBy(1 / 1.2);
  else if (e.key === ' ' || e.key === 'Enter') { if (!e.repeat) tap(...centreOfGlobe()); }
  else return;
  e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.key));
addEventListener('blur', () => keys.clear());

mapButton.addEventListener('click', () => {
  const big = document.body.classList.toggle('big-map');
  mapButton.setAttribute('aria-expanded', big);
  miniMap.resize();
});

function showSound() {
  soundButton.textContent = sound.isMuted() ? 'Sound is off' : 'Sound is on';
}
soundButton.addEventListener('click', () => {
  sound.setMuted(!sound.isMuted());
  sound.wake();
  showSound();
});
showSound();

// ---------- Every frame ----------

const WHITE_GLOW = [1, 0.95, 0.8];
const HOT_GLOW = [1, 0.2, 0.015];

function hover(country, dt) {
  if (country !== hovered) {
    if (hovered && hovered !== ripping) {
      hovered.ground.uniforms.uHover.value = 0;
      setGlow(hovered, WHITE_GLOW, 0);
    }
    hovered = country;
    hoverTime = 0;
  }
  hoverTime += dt;
  if (!country) return;
  const jiggle = calm() ? 0 : Math.cos(28 * hoverTime);
  country.height = 0.012 * (1 - Math.exp(-7 * hoverTime) * jiggle);
  country.ground.uniforms.uHover.value = Math.min(1, hoverTime * 8);
  setGlow(country, WHITE_GLOW, Math.min(1.1, hoverTime * 9));
}

// It doesn't want to come. Cracks race round the border while it strains upwards.
function strain(c, dt) {
  const t = Math.min(1, since / ripSeconds(c));
  c.height = Math.max(c.height * Math.exp(-6 * dt), 0.02 * t * t);
  if (!calm()) {
    c.height += 0.0035 * t * Math.sin(since * 95) * Math.sin(since * 37);
    rumbling = t * (0.12 + 0.4 * c.power);
    effects.strain(c, c.power, t * (1 + 9 * c.power) * dt * 60);
  }
  setGlow(c, HOT_GLOW, 1.6 + 1.6 * t, { progress: t * 1.3, jagged: 1 });
  if (t === 1) tearOut(c);
}

function hang(c, dt) {
  const t = Math.min(1, since / 0.45) - 1;
  const pop = calm() ? 1 : 1 + 3.2 * t ** 3 + 2.2 * t ** 2; // overshoots, then stops dead
  c.height = 0.02 + (hangHeight(c) - 0.02) * pop;
  c.turn.multiplyQuaternions(inverse.copy(globe.quaternion).invert(), heldTurn);
  takeAim(c);
  miniMap.move(turnOf(c));
  if (!calm() && Math.random() < dt * 14 * Math.exp(-since * 0.4)) effects.crumble(c, c.height, c.power);
  setGlow(c, HOT_GLOW, 0.55 + 2.2 * Math.exp(-since * 1.6), { jagged: 0.6 });
}

// Rears up, then comes down like the end of the Cretaceous.
function plummet(c, dt) {
  const start = hangHeight(c);
  const peak = start * (1.3 + 0.8 * c.power);
  if (since < WIND_UP) {
    const t = since / WIND_UP;
    c.height = start + (peak - start) * (1 - (1 - t) ** 2);
  } else {
    const t = Math.min(1, (since - WIND_UP) / DROP);
    c.height = peak * (1 - t * t);
    setGlow(c, HOT_GLOW, 1.5 + 2 * t, { jagged: 1 });
    if (!calm()) effects.plunge(c, c.height, c.power, (3 + 26 * c.power) * dt * 60);
    if (t === 1) land();
  }
}

function moveCountries(dt) {
  since += dt;
  rumbling = 0;
  if (ripping) strain(ripping, dt);
  else if (held) hang(held, dt);
  else if (falling) plummet(falling, dt);

  inverse.copy(globe.quaternion).invert();
  // Bottom of the heap first, so that whatever is on top knows how far it has been carried.
  for (const c of [...countries.filter((other) => !pile.includes(other)), ...pile]) {
    const busy = c === ripping || c === held || c === falling;
    if (!busy && c !== hovered && c.height) c.height = c.height < 0.0002 ? 0 : c.height * Math.exp(-12 * dt);
    let height = c.height;
    if (!busy && !c.on.length) height += effects.hop(c);
    if (c.moved) {
      if (c !== held || since > 0.6) c.heat *= Math.exp(-0.3 * dt);
      c.mesh.material[1].uniforms.uHeat.value = Math.min(1, c.heat);
      c.pit.age += dt;
      c.pit.heat.value = 0.4 + 0.6 * Math.exp(-0.35 * c.pit.age) + 0.05 * Math.sin(shared.uTime.value * 1.7);
      c.pit.rim.value = 0.5 + 2.2 * Math.exp(-0.8 * c.pit.age);
      if (!busy && c !== hovered && c !== below?.country) { // cooling down after landing, with a bounce or two
        c.landed += dt;
        setGlow(c, HOT_GLOW, 3 * Math.exp(-0.7 * c.landed), { jagged: 1 });
        if (!calm()) height += (0.006 + 0.02 * c.power) * Math.exp(-7 * c.landed) * Math.abs(Math.sin(15 * c.landed));
      }
    }
    // Lifted straight up as one solid piece, never scaled, so its size stays honest.
    // Leaning up the screen lets you see the shadow underneath.
    lean.set(0, c === held || c === falling ? 0.75 : 0.35, 0).applyQuaternion(inverse);
    up.fromArray(c.middle).applyQuaternion(c.turn);
    c.mesh.position.copy(up.add(lean)).multiplyScalar(height);
    const carrier = c.on.reduce((most, b) => (b.mesh.position.length() > (most?.mesh.position.length() ?? 0) ? b : most), null);
    if (carrier) c.mesh.position.add(carrier.mesh.position);
    c.mesh.scale.setScalar(1 + c.level);
  }
  const lifted = held ?? falling;
  if (lifted) {
    shadow.quaternion.copy(lifted.turn);
    shadow.scale.setScalar(1.0065 + drops * 0.0004);
  }
}

// Start sharp, and ease off if this machine can't keep up.
let sharpness = Math.min(devicePixelRatio, isPhone ? 1.75 : 2);
let slowness = 16;
let settled = 0;
function watchSpeed(milliseconds) {
  // Judge it on ordinary turning, not on the odd explosion.
  if (++settled < 90 || milliseconds > 200 || effects.puffs.length > 50) return;
  slowness += (milliseconds - slowness) * 0.03;
  if (slowness > 23 && sharpness > 0.8) {
    sharpness = Math.max(0.8, sharpness * 0.8);
    slowness = 16;
    settled = 0;
    resize();
  }
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setPixelRatio(sharpness);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(sharpness);
  composer.setSize(w, h);
  stars.material.uniforms.uPixels.value = sharpness;
  effects.puffPoints.material.uniforms.uScale.value = (h * sharpness) / Math.tan((camera.fov / 2) * RAD);
  miniMap.resize();
}
addEventListener('resize', resize);
resize();

// Get every shader ready now, so that the first rip doesn't stutter.
{
  const spare = new THREE.Group();
  for (const material of [shaders.rockMaterial({ pit: true }), shaders.glowMaterial(), shaders.holeMaterial, shadow.material]) {
    spare.add(new THREE.Mesh(sea.geometry, material));
  }
  for (const thing of [effects.puffPoints, effects.pebbles, effects.flashSprite, shadow]) thing.visible = true;
  scene.add(spare);
  renderer.setRenderTarget(composer.renderTarget1);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  scene.remove(spare); // the materials are never thrown away, so the shaders stay ready
  shadow.visible = false;
}
document.body.classList.remove('loading');

let previous = performance.now();
const yaw = new THREE.Quaternion();
renderer.setAnimationLoop((now) => {
  const real = Math.min(0.05, Math.max(0, now - previous) / 1000);
  watchSpeed(now - previous);
  previous = now;
  freeze = Math.max(0, freeze - real);
  const dt = freeze > 0 ? 0 : real; // the split second when the world stops

  const keySpeed = (70 / Math.sqrt(view.zoom)) * real;
  turnBy(
    (keys.has('ArrowLeft') - keys.has('ArrowRight')) * keySpeed,
    (keys.has('ArrowUp') - keys.has('ArrowDown')) * keySpeed,
  );
  if (!fingers.size) {
    turnBy(view.spinLon * real, view.spinLat * real);
    view.spinLon *= Math.exp(-4 * real);
    view.spinLat *= Math.exp(-4 * real);
  }
  aim();
  placeCamera();
  camera.updateMatrixWorld();

  shared.uTime.value += dt;
  clouds.rotation.y += dt * 0.004;
  clouds.updateMatrixWorld();
  shared.uCloudTurn.value.setFromMatrix4(matrix.copy(clouds.matrixWorld).transpose());
  clouds.material.uniforms.uThickness.value = 0.8 / view.zoom ** 0.7;
  // The stars drift a little as you turn, because they're so much further away.
  sky.quaternion.setFromAxisAngle(Y, -view.lon * RAD * 0.12).premultiply(yaw.setFromAxisAngle(X, view.lat * RAD * 0.12));

  const target = usingKeys ? centreOfGlobe() : !fingers.size && mouse;
  hover(target && !held && !falling && !ripping ? countryAt(...target) : null, dt);
  canvas.style.cursor = fingers.size ? 'grabbing' : hovered || held ? 'pointer' : 'grab';
  moveCountries(dt);
  effects.update(dt, camera);
  const name = (ripping ?? held ?? falling ?? hovered)?.name ?? '';
  if (nameLabel.textContent !== name) nameLabel.textContent = name;

  const jolt = (shake * shake * 0.022 + shake * 0.008 + rumbling * 0.009) * (camera.position.z - 1) * 0.5;
  if (jolt > 0.0001) {
    const t = now / 1000;
    camera.position.x += jolt * (Math.sin(t * 71) + Math.sin(t * 113 + 1));
    camera.position.y += jolt * (Math.sin(t * 83 + 2) + Math.sin(t * 127));
    camera.updateMatrixWorld();
  }
  shake *= Math.exp(-3.6 * real);
  miniMap.update(real);
  composer.render(real);
});

// Handy for poking at things from the browser console.
globalThis.app = { countries, view, miniMap, renderer, effects, shared, pickUp, letGo, countryAt, below: () => below, holding: () => held?.name ?? null, sharpness: () => sharpness };
