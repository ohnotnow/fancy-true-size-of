import * as THREE from 'three';
import { prepareRing, RAD } from './geo.js';
import { buildCountry } from './mesh.js';
import { MiniMap } from './minimap.js';

const COLOURS = ['#e8998d', '#f2d388', '#a9c99a', '#e6b17e', '#c5a3c9', '#f0e2b6', '#8fc1b5'];
const SEA = '#3f7f9f';
const EARTH = '#6b4a2f';
const HANG_HEIGHT = 0.13;
const GRAVITY = 6.5;
const TAP_PIXELS = 8;

const canvas = document.querySelector('#globe');
const nameLabel = document.querySelector('#name');
const announcer = document.querySelector('#announcer');
const mapButton = document.querySelector('#map');
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => calmQuery.matches;

// ---------- The scene ----------

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 20);
const sun = new THREE.DirectionalLight('#fff', 2.2);
sun.position.set(-2, 2.5, 4);
scene.add(sun, new THREE.HemisphereLight('#fff', '#8899bb', 1.5));

const globe = new THREE.Group();
scene.add(globe);
const ocean = new THREE.Mesh(new THREE.SphereGeometry(0.99, 160, 80), new THREE.MeshLambertMaterial({ color: SEA }));
globe.add(ocean);

const sideMaterial = new THREE.MeshLambertMaterial({ color: EARTH, flatShading: true, side: THREE.DoubleSide });
const dirtMaterial = new THREE.MeshLambertMaterial({ color: EARTH });
const lineMaterial = new THREE.LineBasicMaterial({ color: '#14213d', transparent: true, opacity: 0.55 });
const topMaterials = COLOURS.map((color) => new THREE.MeshLambertMaterial({ color }));
const shadow = new THREE.Mesh(
  new THREE.BufferGeometry(),
  new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4, depthWrite: false }),
);
shadow.visible = false;
globe.add(shadow);

const response = await fetch('data/countries.json');
if (!response.ok) throw new Error('Could not load the countries: ' + response.status);

const countries = (await response.json()).map(({ name, colour, polygons }) => {
  const prepared = polygons.map((rings) => rings.map(prepareRing));
  const { slab, top, outline, area, middle } = buildCountry(prepared);
  const mesh = new THREE.Mesh(slab, [topMaterials[colour - 1], sideMaterial]);
  const lines = new THREE.LineSegments(outline, lineMaterial);
  lines.scale.setScalar(1.0008);
  mesh.add(lines);
  globe.add(mesh);
  const country = {
    name, area, mesh, top,
    polygons: prepared,
    middle: middle.toArray(),
    css: COLOURS[colour - 1],
    turn: mesh.quaternion, // how far it has been moved from home
    height: 0,
    level: 0, // later drops sit a whisker higher, so they cover earlier ones
    moved: false,
    dirt: null,
  };
  mesh.userData.country = country;
  return country;
});
const pickable = [ocean, ...countries.map((c) => c.mesh)];
const miniMap = new MiniMap(mapButton.querySelector('canvas'), countries, { calm });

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

let held = null;
let falling = null;
let hovered = null;
let hoverTime = 0;
let heldFor = 0;
let shake = 0;
let drops = 0;
const heldTurn = new THREE.Quaternion(); // where the held country hangs, relative to the screen
const inverse = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const up = new THREE.Vector3();
const lean = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function countryAt(x, y) {
  pointer.set((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObjects(pickable, false)[0]?.object.userData.country ?? null;
}

const centreOfGlobe = () => {
  const { clientWidth: w, clientHeight: h } = canvas;
  return w > h ? [w * 0.34, h / 2] : [w / 2, h * 0.38];
};

const turnOf = ({ turn }) => {
  const e = matrix.makeRotationFromQuaternion(turn).elements;
  return [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
};

function pickUp(country) {
  if (falling) land();
  if (!country.dirt) {
    country.dirt = new THREE.Mesh(country.top, dirtMaterial);
    country.dirt.scale.setScalar(0.993);
    globe.add(country.dirt);
  }
  country.moved = true;
  held = country;
  heldFor = 0;
  heldTurn.multiplyQuaternions(globe.quaternion, country.turn);
  shadow.geometry = country.top;
  shadow.visible = true;
  shake = calm() ? 0 : 1;
  miniMap.pickUp(country, turnOf(country));
  announcer.textContent = 'Picked up ' + country.name;
}

function letGo() {
  falling = held;
  falling.speed = 0;
  held = null;
}

function land() {
  const country = falling;
  falling = null;
  country.height = 0;
  country.level = 0.003 + ++drops * 0.0004;
  shadow.visible = false;
  shake = calm() ? 0 : 0.5;
  miniMap.plop();
  announcer.textContent = 'Put down ' + country.name;
}

function tap(x, y) {
  if (held) return letGo();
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

// ---------- Every frame ----------

function hover(country, dt) {
  if (country !== hovered) {
    hovered = country;
    hoverTime = 0;
  }
  hoverTime += dt;
  if (country) {
    const jiggle = calm() ? 0 : Math.cos(28 * hoverTime);
    country.height = 0.014 * (1 - Math.exp(-7 * hoverTime) * jiggle);
  }
}

function moveCountries(dt) {
  for (const c of countries) {
    if (c === held) {
      heldFor += dt;
      const t = Math.min(1, heldFor / 0.4) - 1;
      const pop = calm() ? 1 : 1 + 2.7 * t ** 3 + 1.7 * t ** 2; // overshoots, then stops dead
      c.height = HANG_HEIGHT * pop;
      c.turn.multiplyQuaternions(inverse.copy(globe.quaternion).invert(), heldTurn);
      miniMap.move(turnOf(c));
    } else if (c === falling) {
      c.speed += GRAVITY * dt;
      c.height -= c.speed * dt;
      if (c.height <= 0) land();
    } else if (c !== hovered && c.height) {
      c.height = c.height < 0.0002 ? 0 : c.height * Math.exp(-12 * dt);
    }
    // Lifted straight up as one solid piece, never scaled, so its size stays honest.
    // Leaning a touch up the screen lets you see the shadow underneath.
    up.fromArray(c.middle).applyQuaternion(c.turn);
    lean.set(0, 0.35, 0).applyQuaternion(inverse.copy(globe.quaternion).invert());
    c.mesh.position.copy(up.add(lean)).multiplyScalar(c.height);
    c.mesh.scale.setScalar(1 + c.level);
  }
  const lifted = held ?? falling;
  if (lifted) {
    shadow.quaternion.copy(lifted.turn);
    shadow.scale.setScalar(1.0035 + drops * 0.0004);
  }
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  miniMap.resize();
}
addEventListener('resize', resize);
resize();

let previous = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, Math.max(0, now - previous) / 1000);
  previous = now;

  const keySpeed = (70 / Math.sqrt(view.zoom)) * dt;
  turnBy(
    (keys.has('ArrowLeft') - keys.has('ArrowRight')) * keySpeed,
    (keys.has('ArrowUp') - keys.has('ArrowDown')) * keySpeed,
  );
  if (!fingers.size) {
    turnBy(view.spinLon * dt, view.spinLat * dt);
    view.spinLon *= Math.exp(-4 * dt);
    view.spinLat *= Math.exp(-4 * dt);
  }
  aim();
  placeCamera();
  camera.updateMatrixWorld();

  const target = usingKeys ? centreOfGlobe() : !fingers.size && mouse;
  hover(target && !held && !falling ? countryAt(...target) : null, dt);
  canvas.style.cursor = fingers.size ? 'grabbing' : hovered || held ? 'pointer' : 'grab';
  moveCountries(dt);
  const name = (held ?? falling ?? hovered)?.name ?? '';
  if (nameLabel.textContent !== name) nameLabel.textContent = name;

  if (shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * 0.035 * shake;
    camera.position.y += (Math.random() - 0.5) * 0.035 * shake;
    shake *= Math.exp(-9 * dt);
  }
  miniMap.update(dt);
  renderer.render(scene, camera);
});

// Handy for poking at things from the browser console.
globalThis.app = { countries, view, miniMap, renderer, pickUp, letGo, holding: () => held?.name ?? null };
