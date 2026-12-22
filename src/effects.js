// Dust, flying turf, splashes, worms, and the ripple that runs round the planet.
// Positions are in the planet's own frame, so everything turns with the ground.
import * as THREE from 'three';
import { blobMaterial, clodMaterial, puffMaterial, shared, WAVE_SPEED, wormMaterial } from './shaders.js';

const MAX_PUFFS = 1800;
const MAX_BITS = 260;
const GRAVITY = 1.5;

const DUST = [0.62, 0.49, 0.34];
const SPRAY = [0.82, 0.93, 1.0];
const SOIL = [[0.2, 0.1, 0.045], [0.27, 0.15, 0.07], [0.16, 0.36, 0.06], [0.22, 0.45, 0.08]]; // two of mud, two of grass
const WATER = [[0.12, 0.5, 0.95], [0.25, 0.68, 1.0]];

// Little countries make little messes: 1 for anything the size of England or more.
const scaleOf = (country) => Math.min(1, Math.sqrt(country.area) / 0.06);
const random = (from, to) => from + Math.random() * (to - from);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const UP = new THREE.Vector3(0, 1, 0);
const wormShape = new THREE.CapsuleGeometry(0.1, 0.8, 5, 10, 14).translate(0, 0.5, 0);

// A handful of worms or roots. Each has a place, a direction to point in, and a length.
export function makeWorms(spots, { root = false, jelly } = {}) {
  const shape = wormShape.clone();
  const look = new Float32Array(spots.length * 3);
  spots.forEach((_, i) => look.set([Math.random(), root ? 0.7 : 1, root ? 1 : 0], i * 3));
  shape.setAttribute('look', new THREE.InstancedBufferAttribute(look, 3));
  const worms = new THREE.InstancedMesh(shape, wormMaterial(jelly), spots.length);
  worms.frustumCulled = false;
  const [q, spin, m] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Matrix4()];
  worms.pose = (i, long) => {
    const { at, towards, length } = spots[i];
    q.setFromUnitVectors(UP, towards).multiply(spin.setFromAxisAngle(UP, i * 2.4));
    // Shrinks down into its hole when it's shy.
    m.compose(at, q, new THREE.Vector3(length, length * Math.max(0.001, long), length));
    worms.setMatrixAt(i, m);
    worms.instanceMatrix.needsUpdate = true;
  };
  spots.forEach((_, i) => worms.pose(i, root ? 1 : 0));
  return worms;
}

// Things that get thrown about: lumps of turf, drops of water and the odd worm.
class Bits {
  constructor(globe, shape, material) {
    this.list = [];
    this.mesh = new THREE.InstancedMesh(shape, material, MAX_BITS);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    globe.add(this.mesh);
  }

  add(at, velocity, size, tint = [1, 1, 1]) {
    if (this.list.length >= MAX_BITS) return;
    this.list.push({
      at: at.clone(), velocity: velocity.clone(), size, tint, age: 0, bounced: false,
      axis: new THREE.Vector3().randomDirection(), spin: random(2, 9),
    });
  }

  update(dt, { round = false, landed } = {}) {
    const [m, q, scale, up, colour] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
    let n = 0;
    for (const b of this.list) {
      b.age += dt;
      up.copy(b.at).normalize();
      b.velocity.addScaledVector(up, -GRAVITY * dt);
      b.at.addScaledVector(b.velocity, dt);
      const falling = b.velocity.dot(up);
      if (b.at.lengthSq() < 1 && falling < 0) {
        landed?.(b);
        if (b.bounced || round) continue;
        b.bounced = true; // one little bounce, then gone
        b.velocity.addScaledVector(up, -1.35 * falling).multiplyScalar(0.6);
      }
      if (b.age > 5) continue;
      if (round) { // drops stretch the way they're going
        const speed = b.velocity.length();
        q.setFromUnitVectors(UP, scale.copy(b.velocity).divideScalar(speed || 1));
        const long = 1 + Math.min(0.9, speed * 1.3);
        scale.set(b.size / Math.sqrt(long), b.size * long, b.size / Math.sqrt(long));
      } else {
        q.setFromAxisAngle(b.axis, b.age * b.spin);
        scale.setScalar(b.size);
      }
      this.mesh.setMatrixAt(n, m.compose(b.at, q, scale));
      this.mesh.setColorAt(n, colour.setRGB(...b.tint));
      this.list[n++] = b;
    }
    this.list.length = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Effects {
  constructor(globe, { calm }) {
    this.calm = calm;
    this.globe = globe;
    this.puffs = [];
    this.wave = null;

    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'look', 'colour']) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    }
    this.puffPoints = new THREE.Points(g, puffMaterial());
    this.puffPoints.frustumCulled = false;
    this.puffPoints.renderOrder = 5;
    globe.add(this.puffPoints);

    const lump = new THREE.IcosahedronGeometry(1, 0);
    const p = lump.attributes.position;
    for (let i = 0; i < p.count; i++) { // knock it out of shape, moving matching corners together
      const k = 0.75 + 0.5 * Math.abs(Math.sin(p.getX(i) * 9.1 + p.getY(i) * 5.3 + p.getZ(i) * 7.7));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    this.clods = new Bits(globe, lump, clodMaterial());
    this.blobs = new Bits(globe, new THREE.SphereGeometry(1, 18, 12), blobMaterial());
    const flying = wormShape.clone().translate(0, -0.5, 0);
    const look = new Float32Array(MAX_BITS * 3);
    for (let i = 0; i < MAX_BITS; i++) look.set([(i * 0.37) % 1, 1.6, 0], i * 3);
    flying.setAttribute('look', new THREE.InstancedBufferAttribute(look, 3));
    this.worms = new Bits(globe, flying, wormMaterial());
  }

  puff(at, velocity, { size, life, colour = DUST, opacity = 0.6, grow = 2.5, drag = 2.5, fall = 0.15 }) {
    if (this.puffs.length >= MAX_PUFFS) return;
    const tint = random(0.85, 1.12);
    this.puffs.push({
      at: at.clone(), velocity: velocity.clone(), size, life, opacity, grow, drag, fall,
      colour: colour.map((c) => c * tint), age: 0, seed: Math.random(),
    });
  }

  // Calls back with a random spot on a country's border, and the way out from its middle.
  aroundEdge(country, count, callback) {
    const [at, out, up] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const middle = new THREE.Vector3().fromArray(country.middle).applyQuaternion(country.turn);
    const { points, lines } = country.border;
    for (let i = 0; i < count; i++) {
      up.copy(points[lines[Math.floor(Math.random() * lines.length)]]).applyQuaternion(country.turn);
      out.copy(up).addScaledVector(middle, -up.dot(middle)).normalize();
      callback(at.copy(up), out, up);
    }
  }

  // While it's still stuck: soil trickling out of the gap.
  strain(country, power, amount) {
    const v = new THREE.Vector3();
    const s = scaleOf(country);
    this.aroundEdge(country, amount, (at, out, up) => {
      v.copy(up).multiplyScalar(random(0.08, 0.3) * (0.4 + power) * s).addScaledVector(out, random(-0.02, 0.06));
      if (Math.random() < 0.35) this.puff(at, v, { size: s * random(0.006, 0.014) + 0.014 * power, life: random(0.4, 0.9), opacity: 0.45 });
      if (Math.random() < 0.3) this.clods.add(at, v.multiplyScalar(1.7), s * random(0.0015, 0.004) + 0.003 * power, pick(SOIL));
    });
  }

  tear(country, power) {
    const v = new THREE.Vector3();
    const s = scaleOf(country);
    const few = (this.calm() ? 0.3 : 1) * (0.3 + 0.7 * s);
    this.aroundEdge(country, few * (20 + 110 * power), (at, out, up) => {
      v.copy(out).multiplyScalar(random(0.03, 0.2) * (0.5 + power)).addScaledVector(up, random(0.02, 0.2) * (0.5 + power)).multiplyScalar(s);
      this.puff(at, v, { size: s * random(0.012, 0.024) + 0.034 * power * s, life: random(0.6, 1.4), opacity: 0.5 });
    });
    const fling = (bits, count, size) => this.aroundEdge(country, few * count, (at, out, up) => {
      at.multiplyScalar(random(1.01, 1.06));
      v.copy(out).multiplyScalar(random(-0.1, 0.25)).addScaledVector(up, random(0.1, 0.55)).multiplyScalar(0.35 + 0.65 * s);
      bits.add(at, v, size(), pick(SOIL));
    });
    fling(this.clods, 16 + 100 * power, () => s * random(0.002, 0.007) + 0.008 * power * Math.random());
    if (!this.calm()) fling(this.worms, 2 + 9 * power, () => s * random(0.012, 0.018) + 0.018 * power);
  }

  // Bits dropping off the bottom while it hangs there.
  crumble(country, height, power) {
    const v = new THREE.Vector3();
    this.aroundEdge(country, 1, (at, out, up) => {
      at.addScaledVector(up, height - 0.03).addScaledVector(out, -random(0, 0.02));
      this.clods.add(at, v.copy(out).multiplyScalar(random(-0.03, 0.03)), scaleOf(country) * random(0.0012, 0.003) + 0.003 * power, SOIL[random(0, 2) | 0]);
    });
  }

  impact(country, power, wet) {
    const middle = new THREE.Vector3().fromArray(country.middle).applyQuaternion(country.turn);
    const s = scaleOf(country);
    const few = (this.calm() ? 0.25 : 1) * (0.3 + 0.7 * s);
    const v = new THREE.Vector3();

    // One big soft puff, squeezed out from underneath.
    this.aroundEdge(country, few * (20 + 150 * power), (at, out, up) => {
      const low = Math.random();
      v.copy(out).multiplyScalar(random(0.2, 0.45 + 0.6 * power) * low)
        .addScaledVector(up, random(0.03, 0.16 + 0.25 * power) * (1.2 - low)).multiplyScalar(0.15 + 0.85 * s);
      this.puff(at, v, {
        size: s * (random(0.01, 0.024) + 0.046 * power), life: random(0.45, 0.8) + 0.4 * power * Math.random(),
        colour: wet ? SPRAY : DUST, opacity: wet ? 0.34 : 0.42, drag: 3, fall: wet ? 0.7 : 0.2,
      });
    });
    const fling = (bits, count, size, colours) => this.aroundEdge(country, few * count, (at, out, up) => {
      v.copy(up).multiplyScalar(random(0.25, 0.5 + 0.55 * power)).addScaledVector(out, random(0.05, 0.4)).multiplyScalar(0.3 + 0.7 * s);
      bits.add(at, v, size(), pick(colours));
    });
    if (wet) fling(this.blobs, 24 + 190 * power, () => s * random(0.003, 0.008) + 0.013 * power * Math.random(), WATER);
    else fling(this.clods, 10 + 70 * power, () => s * random(0.002, 0.005) + 0.007 * power * Math.random(), SOIL);

    this.wave = { from: middle, age: 0, power };
    shared.uWaveShape.value.set(
      this.calm() ? 0 : 0.13 * power ** 0.8,
      0.3 + 0.42 * power,
      Math.sqrt(country.area / Math.PI) * 1.25 + 0.02,
    );
  }

  // How far round the ripple has got, as an angle from where it started.
  get reached() { return this.wave ? this.wave.age * WAVE_SPEED : 0; }

  update(dt) {
    this.updatePuffs(dt);
    this.clods.update(dt);
    this.worms.update(dt);
    this.blobs.update(dt, {
      round: true,
      landed: (b) => { if (b.size > 0.005) this.puff(b.at, new THREE.Vector3(), { size: b.size * 2.5, life: 0.4, opacity: 0.35, colour: SPRAY }); },
    });
    if (!this.wave) return;
    this.wave.age += dt;
    const { from, age, power } = this.wave;
    const at = from.clone().applyQuaternion(this.globe.quaternion);
    shared.uWave.value.set(at.x, at.y, at.z, age);
    shared.uClear.value = Math.min(1, power * 2.5) * (1 - THREE.MathUtils.smoothstep(age, 4, 10));
    if (age > 10) this.wave = null;
  }

  updatePuffs(dt) {
    const { position, look, colour } = this.puffPoints.geometry.attributes;
    let n = 0;
    for (const p of this.puffs) {
      p.age += dt;
      if (p.age >= p.life) continue;
      p.velocity.multiplyScalar(Math.exp(-p.drag * dt));
      p.velocity.addScaledVector(p.at, -p.fall * dt);
      p.at.addScaledVector(p.velocity, dt);
      const r = p.at.length();
      if (r < 1.003) p.at.multiplyScalar(1.003 / r); // roll along the ground, not through it
      const t = p.age / p.life;
      p.at.toArray(position.array, n * 3);
      look.setXYZ(n, p.size * (1 + p.grow * Math.sqrt(t)), p.opacity * Math.min(1, p.age * 14) * (1 - t) ** 1.3, p.seed);
      colour.setXYZ(n, ...p.colour);
      this.puffs[n++] = p;
    }
    this.puffs.length = n;
    this.puffPoints.geometry.setDrawRange(0, n);
    this.puffPoints.visible = n > 0;
    if (n) for (const a of [position, look, colour]) a.needsUpdate = true;
  }
}
