import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Balloon } from './balloon.js';
import { Effects, makeWorms } from './effects.js';
import { parseCsv } from './csv.js';
import * as facts from './facts.js';
import { covers, mapStretch, prepareRing, RAD } from './geo.js';
import { buildCountry, buildRibbon } from './mesh.js';
import { MiniMap } from './minimap.js';
import { Party } from './party.js';
import * as shaders from './shaders.js';
import * as sound from './sound.js';
import { Visit } from './visit.js';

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
const readCsv = async (path) => parseCsv(await (await fetch(path)).text());
const [treats, looks, fights, truces, response, day, night, height] = await Promise.all([
  readCsv('data/treats.csv'),
  readCsv('data/looks.csv'),
  readCsv('data/fights.csv'),
  readCsv('data/truces.csv'),
  fetch('data/countries.json'),
  loadMap(sharp ? 'day-8k.jpg' : 'day-4k.jpg', THREE.SRGBColorSpace),
  loadMap('night.jpg', THREE.SRGBColorSpace),
  loadMap('height.jpg', THREE.NoColorSpace),
]);
const pictures = new Map(looks.map((l) => [l.country + '|' + l.treat, l.picture]));
for (const t of treats) t.picture = pictures.get(t.country + '|' + t.treat);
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

const shadow = new THREE.Mesh(new THREE.BufferGeometry(), shaders.flatMaterial('#000', 0.72));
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
  const jelly = shaders.makeJelly();
  jelly.uMiddle.value.set(...middle, Math.min(1.2, Math.sqrt(area / Math.PI) * 1.5));
  const ground = shaders.groundMaterial(jelly);
  const mesh = new THREE.Mesh(slab, [ground, shaders.soilMaterial(jelly)]);
  mesh.frustumCulled = false;
  const lines = new THREE.LineSegments(outline, shaders.flatMaterial('#fff', 0.55, jelly));
  lines.frustumCulled = false;
  lines.scale.setScalar(1.0007);
  mesh.add(lines);
  globe.add(mesh);
  const country = {
    name, people, area, mesh, top, border, ground, jelly,
    polygons: prepared,
    middle: middle.toArray(),
    css: MAP_COLOURS[colour - 1],
    // 0 to 1, by true size. Russia is 1, Greenland is about a half, Luxembourg barely registers.
    power: Math.min(1, Math.sqrt(area) / 0.648) ** 0.75,
    turn: mesh.quaternion, // how far it has been moved from home
    height: 0,
    level: 0, // later drops sit a whisker higher, so they cover earlier ones
    hit: 0, // seconds left to wobble after being hit by flying food
    wobble: { spread: 0, spreadSpeed: 0, flop: 0, flopSpeed: 0, flopRest: 0, ripple: 0, phase: 0 },
    moved: false,
    on: [], // what it's sitting on, if it has been dropped on something
    glow: null,
    pit: null,
  };
  return country;
});
const miniMap = new MiniMap(mapButton.querySelector('canvas'), countries, { calm });
const effects = new Effects(globe, { calm });
const party = new Party({
  treats, fights, truces, canvas, camera, globe, calm,
  layer: document.querySelector('#party'),
  caption: document.querySelector('#caption'),
  panel: document.querySelector('#found'),
  card: document.querySelector('#treat'),
  sounds: sound,
  announce: (words) => { announcer.textContent = words; },
  onHit: (country, force) => { country.hit = 1.5; splat(country, force); },
});

// The glowing outline: made the first time a country needs one.
function glowOf(country) {
  if (!country.glow) {
    const width = Math.min(0.0085, Math.max(0.003, Math.sqrt(country.area) * 0.05));
    country.glow = new THREE.Mesh(buildRibbon(country.border, width), shaders.glowMaterial(country.jelly));
    country.glow.frustumCulled = false;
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

// A random spot on the underside of a country, seen from the inside of the hole it leaves.
function spotUnderneath({ mesh }) {
  const { position } = mesh.geometry.attributes;
  const [, sides] = mesh.geometry.groups;
  const index = mesh.geometry.index.array;
  const count = position.count / 2;
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  let best = null;
  for (let tries = 0; tries < 12; tries++) { // the biggest of a few triangles, to keep away from the edges
    const t = Math.floor(Math.random() * (sides.start / 3)) * 3;
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(position, index[t + k] + count));
    const size = b.clone().sub(a).cross(c.clone().sub(a)).length();
    if (!best || size > best.size) best = { size, at: a.clone().add(b).add(c).divideScalar(3) };
  }
  return best.at;
}

// The hole left behind: cut out of the sea, with soil walls and some surprised residents.
function digPit(country) {
  if (country.pit) return;
  const hole = new THREE.Mesh(country.top, shaders.holeMaterial);
  hole.renderOrder = -2;
  const soil = new THREE.Mesh(country.mesh.geometry, [shaders.nothing, shaders.soilMaterial()]);
  soil.scale.setScalar(0.9998);
  const size = Math.sqrt(country.area);
  const spots = Array.from({ length: Math.round(2 + 11 * country.power) }, () => {
    const at = spotUnderneath(country);
    // Just long enough to peer over the edge.
    const length = Math.min(0.1, (1 - at.length()) * 1.8, Math.max(0.005, size * 0.34));
    return { at, towards: at.clone().normalize(), length };
  });
  const worms = makeWorms(spots);
  for (const thing of [hole, soil, worms]) thing.frustumCulled = false;
  globe.add(hole, soil, worms);
  country.pit = { worms, spots, out: spots.map(() => 0), covered: spots.map(() => false), age: 0 };

  // Roots, dangling from the bottom of the slab.
  const { points, lines } = country.border;
  const roots = Array.from({ length: Math.round(8 + 60 * country.power) }, (_, i) => {
    const edge = i % 3 > 0;
    const at = edge ? points[lines[Math.floor(Math.random() * lines.length)]].clone().multiplyScalar(0.982) : spotUnderneath(country).multiplyScalar(1.004);
    const towards = at.clone().normalize().negate().addScaledVector(new THREE.Vector3().randomDirection(), 0.35).normalize();
    return { at, towards, length: Math.min(0.06, size * 0.22) * (0.5 + Math.random()) };
  });
  country.mesh.add(makeWorms(roots, { root: true, jelly: country.jelly }));
}

// Worms pop up once it's safe, and duck when something is about to land on them.
function moveWorms(dt) {
  for (const { pit } of countries) {
    if (!pit) continue;
    pit.age += dt;
    pit.spots.forEach((_, i) => {
      const goal = !pit.covered[i] && pit.age > 0.7 + i * 0.17 ? 1 : 0;
      if (Math.abs(goal - pit.out[i]) < 0.002) return;
      pit.out[i] += (goal - pit.out[i]) * (1 - Math.exp(-(goal ? 5 : 14) * dt));
      pit.worms.pose(i, pit.out[i]);
    });
  }
}

function checkWorms() {
  for (const { pit } of countries) {
    if (pit) pit.covered = pit.spots.map(({ towards }) => Boolean(topmostAt(towards, held ?? ripping)));
  }
}

// ---------- Bloom, so that shiny things really shine ----------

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
  camera.quaternion.identity();
  visit.aim();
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
let bob = 0; // the camera is on the waterbed too
let bobTime = 0;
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
  glowOf(country);
  digPit(country);
  country.moved = true;
  country.ground.uniforms.uHover.value = 0;
  country.wobble.flopSpeed += calm() ? 0 : 0.5 * spanOf(country);
  checkWorms();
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
  party.clear();
  visit.clear();
  aimedFrom = '';
  effects.tear(country, country.power);
  if (!calm()) shake = 0.3 + 0.4 * country.power;
  sound.tear(country.power);
  miniMap.pickUp(country, turnOf(country));
  announcer.textContent = 'Picked up ' + country.name;
}

// Little ones don't go as high, and nothing flies up your nose when you're zoomed in.
const hangHeight = ({ area }) => (0.15 * (0.35 + 0.65 * Math.min(1, Math.sqrt(area) / 0.1))) / Math.sqrt(view.zoom);

// ---------- Being a gummy ----------

const spanOf = (c) => Math.min(0.5, Math.sqrt(c.area / Math.PI));

// Hits the ground: spreads out, edges slap down, and a ripple runs through it.
function splat(c, force = 1) {
  c.wobble.spreadSpeed += 3.4 * force;
  c.wobble.flopSpeed -= 0.9 * spanOf(c) * force;
  c.wobble.ripple = 0.085 * spanOf(c) * force;
  c.wobble.phase = 0;
}

// Two springs and a ripple. They always settle back to nothing, so its size stays honest.
function jiggle(c, dt) {
  const w = c.wobble;
  const { uJelly } = c.jelly;
  if (calm()) { uJelly.value.set(0, 0, 0, 0); return; }
  const softness = 1 - 0.45 * c.power; // big ones wobble slower
  for (let i = 0; i < 4; i++) {
    const t = dt / 4;
    w.spreadSpeed += (-w.spread * 420 * softness - w.spreadSpeed * 5) * t;
    w.spread += w.spreadSpeed * t;
    w.flopSpeed += ((w.flopRest - w.flop) * 300 * softness - w.flopSpeed * 4.5) * t;
    w.flop += w.flopSpeed * t;
  }
  w.ripple *= Math.exp(-2.3 * dt);
  w.phase += 15 * softness * dt;
  uJelly.value.set(w.spread, w.flop, w.ripple, w.phase);
}

const WIND_UP = 0.24;
const DROP = 0.2;

function letGo() {
  watchBelow(null);
  falling = held;
  held = null;
  since = 0;
  sound.fall(falling.power, WIND_UP + DROP);
}

// Everyone next door. If nobody is (it's an island), then whoever is nearest.
function neighboursOf(c, except) {
  const mine = edgeOf(c, 300);
  const middle = middleOf(c);
  const reach = (spots, from) => Math.max(...spots.map((s) => s.angleTo(from)));
  const far = reach(mine, middle) + 0.35;
  const found = [];
  for (const other of countries) {
    if (other === c || other === except) continue;
    const from = middleOf(other);
    const away = from.angleTo(middle) - far;
    if (away > 1) continue;
    const theirs = edgeOf(other, 300);
    if (away > reach(theirs, from)) continue;
    let nearest = -1;
    for (const a of mine) for (const b of theirs) nearest = Math.max(nearest, a.dot(b));
    found.push({ other, gap: Math.acos(Math.min(1, nearest)), away: from.angleTo(middle) - spanOf(other) });
  }
  const touching = found.filter(({ gap }) => gap < 0.018);
  return (touching.length ? touching : found.sort((a, b) => a.away - b.away).slice(0, 3)).map(({ other }) => other);
}

const visit = new Visit({
  box: document.querySelector('#visit'),
  canvas, camera, globe, calm, edgeOf, middleOf,
  balloon: new Balloon({
    canvas: document.querySelector('#visit canvas'),
    whereOnMap: (c) => miniMap.whereIs(c),
    calm,
    onSag: sound.deflate,
    onPuff: sound.inflate,
  }),
  onTack: (seconds) => {
    sound.tack(seconds);
    if (!calm()) setTimeout(() => { shake = 0.5; }, seconds * 1000);
  },
  onDone: ({ fact }) => { factLabel.textContent = fact; },
  onParty: ({ guest, host, quiet }) => {
    if (quiet) visit.goHome();
    else party.start({ guest, host, neighbours: host ? neighboursOf(host, guest) : [] });
  },
});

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

// Over its own hole isn't enough. It has to be the right way round as well.
const HOME = new THREE.Quaternion();
const isHome = (country, hole) => hole === country && country.turn.angleTo(HOME) < 0.08;

function factAbout(country, { country: under, hole }) {
  if (isHome(country, hole)) return facts.home(country);
  if (under) return facts.compare(country, under);
  if (hole) return facts.plug(country, hole);
  return facts.splash(country, stretchOf(country)).replace(/^Splash! /, '');
}

const stretchOf = (c) => mapStretch(c.polygons, c.area);

// The flat map's side of the story, for the card. Not for a country in a hole: there's nothing to compare.
function tallStory(guest, { country: host, hole }) {
  if (hole && !host) return null;
  const [guestStretch, hostStretch] = [stretchOf(guest), host ? stretchOf(host) : 1];
  const told = facts.flatMap(guest, host, guestStretch / hostStretch);
  return told && { words: told.claim, truth: told.truth, balloon: told.fair ? null : { guest, guestStretch, hostStretch } };
}

function land() {
  const country = falling;
  falling = null;
  const { power } = country;
  const found = lookBelow(country, true);
  const { wet } = found;
  country.height = 0;
  country.level = 0.006 + ++drops * 0.0004;
  country.landed = 0;
  country.on = restingOn(country);
  pile.push(country);
  shadow.visible = false;
  checkWorms();
  effects.impact(country, power, wet);
  if (!calm()) {
    bob = 0.15 + 0.85 * power;
    bobTime = 0;
    splat(country);
  }
  sound.land(power, wet);
  miniMap.plop(power);
  // Some of them are at war for real. Show how big they are, and leave it at that.
  const quiet = Boolean(found.country) && party.between(country, found.country) === 'quiet';
  const fact = quiet ? facts.plainly(country, found.country) : factAbout(country, found);
  const story = {
    guest: country,
    host: found.country,
    quiet,
    title: facts.title(country, { host: found.country, hole: found.hole, home: isHome(country, found.hole), quiet }),
    fact,
    words: fact,
    ...(quiet ? null : tallStory(country, found)),
  };
  announcer.textContent = [story.title + '.', story.balloon && story.words, story.truth, fact].filter(Boolean).join(' ');
  visit.start(story);
}

let onlySkipping = false; // the first tap while the fact is up just hurries things along
function tap(x, y) {
  sound.wake();
  if (onlySkipping || visit.quiet) {
    if (!onlySkipping) visit.skip(); // a finger has already done it, on the way down
    onlySkipping = false;
    return;
  }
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
  onlySkipping = visit.quiet;
  visit.skip();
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
  visit.skip();
  zoomBy(Math.exp(-e.deltaY * 0.0015));
}, { passive: false });

canvas.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  usingKeys = true;
  if (e.key.startsWith('Arrow') || e.key === '+' || e.key === '-') visit.skip();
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
const HELD_GLOW = [1, 0.12, 0.42]; // raspberry, to match the flat map
const CRACK = [0.05, 0.022, 0.01]; // bare soil showing through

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

// It doesn't want to come. The turf splits all round the border while the middle bulges upwards.
function strain(c, dt) {
  const t = Math.min(1, since / ripSeconds(c));
  const pull = Math.min(0.05, 0.02 + 0.09 * spanOf(c)) * t * t;
  c.height = Math.max(c.height * Math.exp(-6 * dt), pull);
  c.wobble.flopRest = calm() ? 0 : pull; // the edges are still stuck down
  if (!calm()) {
    c.height += 0.0025 * t * Math.sin(since * 60) * Math.sin(since * 23);
    rumbling = t * (0.1 + 0.25 * c.power);
    effects.strain(c, c.power, t * (1 + 9 * c.power) * dt * 60);
  }
  setGlow(c, CRACK, 1.6, { progress: t * 1.3, jagged: 1 });
  if (t === 1) tearOut(c);
}

function hang(c, dt) {
  const t = Math.min(1, since / 0.45) - 1;
  const pop = calm() ? 1 : 1 + 3.2 * t ** 3 + 2.2 * t ** 2; // overshoots, then stops dead
  const from = Math.min(0.05, 0.02 + 0.09 * spanOf(c));
  c.height = from + (hangHeight(c) - from) * pop;
  c.wobble.flopRest = calm() ? 0 : 0.05 * spanOf(c); // droops a bit at the edges
  c.turn.multiplyQuaternions(inverse.copy(globe.quaternion).invert(), heldTurn);
  takeAim(c);
  miniMap.move(turnOf(c));
  if (!calm() && Math.random() < dt * 14 * Math.exp(-since * 0.4)) effects.crumble(c, c.height, c.power);
  setGlow(c, HELD_GLOW, Math.min(1.1, since * 4));
}

// Rears up, then belly-flops.
function plummet(c, dt) {
  const start = hangHeight(c);
  const peak = start * (1.3 + 0.8 * c.power);
  if (since < WIND_UP) {
    const t = since / WIND_UP;
    c.height = start + (peak - start) * (1 - (1 - t) ** 2);
  } else {
    const t = Math.min(1, (since - WIND_UP) / DROP);
    c.height = peak * (1 - t * t);
    c.wobble.flopRest = calm() ? 0 : -0.1 * spanOf(c) * t; // the edges trail behind
    if (t === 1) {
      c.wobble.flopRest = 0;
      land();
    }
  }
}

// While the fact is up, the two countries it's about are outlined to match.
let outlined = [];
function updateVisit(dt) {
  const before = visit.close;
  visit.update(dt);
  if (!before && visit.close) sound.swoop(1);
  if (visit.now?.over && party.active) party.clear(true); // time to go home
  const { guest, host } = visit.quiet ? visit.now : {};
  for (const c of outlined) if (c !== guest && c !== host && c !== hovered && c !== ripping && c !== held) setGlow(c, WHITE_GLOW, 0);
  if (guest) setGlow(guest, HELD_GLOW, 1.1);
  if (host) setGlow(host, AIM_GLOW, 1.1);
  outlined = [guest, host].filter(Boolean);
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
    if (c.hit > 0 && !c.moved) {
      c.hit -= dt;
      jiggle(c, dt);
      height += Math.abs(c.wobble.ripple) + Math.max(0, c.wobble.flop) * 1.9;
      if (c.hit <= 0) c.jelly.uJelly.value.set(0, 0, 0, 0);
    }
    if (c.moved) {
      jiggle(c, dt);
      const fresh = busy ? 1 : Math.exp(-0.9 * (c.landed += dt));
      c.ground.uniforms.uGloss.value = c === ripping ? 0 : fresh * (busy ? 0.3 : 0.7);
      if (!busy && c !== hovered && c !== below?.country && !(visit.quiet && (c === visit.now.guest || c === visit.now.host))) setGlow(c, HELD_GLOW, 1.1 * Math.exp(-3 * c.landed));
      // Don't let the wobbles dip below whatever it's sitting on.
      if (!busy) height += Math.abs(c.wobble.ripple) + Math.max(0, c.wobble.flop) * 1.9;
    }
    // Lifted straight up, never scaled, so once the wobbling stops its size is honest.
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
  for (const material of [shaders.glowMaterial(), shaders.holeMaterial]) spare.add(new THREE.Mesh(sea.geometry, material));
  spare.add(makeWorms([{ at: new THREE.Vector3(), towards: Y, length: 1 }]));
  for (const thing of [effects.puffPoints, effects.clods.mesh, effects.blobs.mesh, effects.worms.mesh, shadow]) thing.visible = true;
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
  const dt = real;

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
  clouds.material.uniforms.uThickness.value = (0.8 / view.zoom ** 0.7) * (1 - 0.75 * visit.close);
  // The stars drift a little as you turn, because they're so much further away.
  sky.quaternion.setFromAxisAngle(Y, -view.lon * RAD * 0.12).premultiply(yaw.setFromAxisAngle(X, view.lat * RAD * 0.12));

  const target = usingKeys ? centreOfGlobe() : !fingers.size && mouse;
  hover(target && !held && !falling && !ripping && !visit.quiet ? countryAt(...target) : null, dt);
  canvas.style.cursor = fingers.size ? 'grabbing' : hovered || held ? 'pointer' : 'grab';
  moveCountries(dt);
  moveWorms(dt);
  effects.update(dt);
  updateVisit(dt);
  // The big name keeps quiet until everyone has gone home.
  const partying = visit.now && (!visit.now.partied || party.busy);
  const name = (ripping ?? held ?? falling ?? (partying ? null : hovered))?.name ?? '';
  if (nameLabel.textContent !== name) nameLabel.textContent = name;

  bobTime += real;
  if (bob * Math.exp(-2.4 * bobTime) > 0.002) {
    camera.position.y -= 0.07 * bob * (camera.position.z - 1) * 0.5 * Math.sin(9 * bobTime) * Math.exp(-2.4 * bobTime);
    camera.updateMatrixWorld();
  }
  const jolt = (shake * 0.012 + rumbling * 0.009) * (camera.position.z - 1) * 0.5;
  if (jolt > 0.0001) {
    const t = now / 1000;
    camera.position.x += jolt * (Math.sin(t * 71) + Math.sin(t * 113 + 1));
    camera.position.y += jolt * (Math.sin(t * 83 + 2) + Math.sin(t * 127));
    camera.updateMatrixWorld();
  }
  shake *= Math.exp(-6 * real);
  party.update(real);
  miniMap.update(real);
  composer.render(real);
});

// Handy for poking at things from the browser console.
globalThis.app = { visit, neighboursOf, party, countries, view, miniMap, renderer, effects, shared, pickUp, letGo, countryAt, below: () => below, holding: () => held?.name ?? null, sharpness: () => sharpness };
