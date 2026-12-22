// Dust, flying rocks, the flash, shockwaves and scorch marks.
// Positions are in the planet's own frame, so everything turns with the ground.
import * as THREE from 'three';
import { flashMaterial, MAX_SCARS, pebbleMaterial, puffMaterial, shared } from './shaders.js';

const MAX_PUFFS = 2600;
const MAX_ROCKS = 280;
const GRAVITY = 1.5;
const SHOCK_SPEED = 2.1; // radians a second

const DUST = [0.56, 0.42, 0.29];
const SPRAY = [0.82, 0.93, 1.0];

// Little countries make little messes: 1 for anything the size of England or more.
const scaleOf = (country) => Math.min(1, Math.sqrt(country.area) / 0.06);

const random = (from, to) => from + Math.random() * (to - from);

export class Effects {
  constructor(scene, globe, { calm }) {
    this.calm = calm;
    this.globe = globe;
    this.puffs = [];
    this.rocks = [];
    this.shock = null;
    this.veil = null;
    this.flash = 0;
    this.scars = [];
    this.scarNumber = 0;

    const g = new THREE.BufferGeometry();
    const attribute = (size) => new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attribute(3));
    g.setAttribute('look', attribute(4));
    g.setAttribute('colour', attribute(3));
    this.puffPoints = new THREE.Points(g, puffMaterial());
    this.puffPoints.frustumCulled = false;
    this.puffPoints.renderOrder = 5;

    const pebble = new THREE.IcosahedronGeometry(1, 0);
    const p = pebble.attributes.position;
    for (let i = 0; i < p.count; i++) { // knock it out of shape, moving matching corners together
      const k = 0.75 + 0.5 * Math.abs(Math.sin(p.getX(i) * 9.1 + p.getY(i) * 5.3 + p.getZ(i) * 7.7));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    pebble.setAttribute('heat', new THREE.InstancedBufferAttribute(new Float32Array(MAX_ROCKS), 1));
    this.pebbles = new THREE.InstancedMesh(pebble, pebbleMaterial(), MAX_ROCKS);
    this.pebbles.frustumCulled = false;
    this.pebbles.count = 0;
    globe.add(this.puffPoints, this.pebbles);

    this.flashSprite = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flashMaterial());
    this.flashSprite.visible = false;
    this.flashSprite.renderOrder = 10;
    this.flashAt = new THREE.Vector3();
    scene.add(this.flashSprite);
  }

  puff(at, velocity, { size, life, colour = DUST, opacity = 0.6, heat = 0, grow = 2.5, drag = 2.5, fall = 0.15 }) {
    if (this.puffs.length >= MAX_PUFFS) return;
    const tint = random(0.8, 1.15);
    this.puffs.push({
      at: at.clone(), velocity: velocity.clone(), size, life, opacity, heat, grow, drag, fall,
      colour: colour.map((c) => c * tint), age: 0, seed: Math.random(),
    });
  }

  rock(at, velocity, size, heat) {
    if (this.rocks.length >= MAX_ROCKS) return;
    this.rocks.push({
      at: at.clone(), velocity: velocity.clone(), size, heat, age: 0,
      axis: new THREE.Vector3().randomDirection(), spin: random(2, 9),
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

  // While it's still stuck: dust squirting out of the cracks.
  strain(country, power, amount) {
    const v = new THREE.Vector3();
    const s = scaleOf(country);
    this.aroundEdge(country, amount, (at, out, up) => {
      v.copy(up).multiplyScalar(random(0.08, 0.3) * (0.4 + power) * s).addScaledVector(out, random(-0.02, 0.06));
      this.puff(at, v, { size: s * random(0.008, 0.02) + 0.02 * power, life: random(0.4, 0.9), opacity: 0.5, heat: Math.random() < 0.25 ? 0.5 : 0 });
      if (Math.random() < 0.12) this.rock(at, v.multiplyScalar(1.7), s * random(0.0015, 0.004) + 0.003 * power, random(0, 0.8));
    });
  }

  tear(country, power) {
    const v = new THREE.Vector3();
    const s = scaleOf(country);
    const few = (this.calm() ? 0.3 : 1) * (0.3 + 0.7 * s);
    this.aroundEdge(country, few * (50 + 420 * power), (at, out, up) => {
      v.copy(out).multiplyScalar(random(0.03, 0.22) * (0.5 + power)).addScaledVector(up, random(0.02, 0.22) * (0.5 + power)).multiplyScalar(s);
      this.puff(at, v, { size: s * random(0.015, 0.03) + 0.045 * power * s, life: random(0.7, 1.9), opacity: 0.55, heat: Math.random() < 0.3 ? 0.9 : 0.1 });
    });
    this.aroundEdge(country, few * (10 + 90 * power), (at, out, up) => {
      at.multiplyScalar(random(1.01, 1.08));
      v.copy(out).multiplyScalar(random(-0.15, 0.2)).addScaledVector(up, random(-0.05, 0.4)).multiplyScalar(0.3 + 0.7 * s);
      this.rock(at, v, s * random(0.002, 0.006) + 0.007 * power * Math.random(), random(0.3, 1));
    });
  }

  // Bits dropping off the bottom while it hangs there.
  crumble(country, height, power) {
    const v = new THREE.Vector3();
    this.aroundEdge(country, 1, (at, out, up) => {
      at.addScaledVector(up, height - 0.03).addScaledVector(out, -random(0, 0.02));
      this.rock(at, v.copy(out).multiplyScalar(random(-0.03, 0.03)), scaleOf(country) * random(0.0012, 0.003) + 0.003 * power, random(0, 0.7));
    });
  }

  // Fire streaming off the edges on the way down.
  plunge(country, height, power, amount) {
    const v = new THREE.Vector3();
    this.aroundEdge(country, amount, (at, out, up) => {
      at.addScaledVector(up, height);
      v.copy(up).multiplyScalar(random(0.3, 0.7)).addScaledVector(out, random(0, 0.1));
      this.puff(at, v, { size: scaleOf(country) * random(0.01, 0.025) + 0.03 * power, life: random(0.15, 0.4), opacity: 0.6, heat: 1.6, grow: 1 });
    });
  }

  impact(country, power, wet, number) {
    const middle = new THREE.Vector3().fromArray(country.middle).applyQuaternion(country.turn);
    const s = scaleOf(country);
    const few = (this.calm() ? 0.25 : 1) * (0.3 + 0.7 * s);
    const v = new THREE.Vector3();
    const colour = wet ? SPRAY : DUST;

    // A wall of dust (or spray) rolling outwards.
    this.aroundEdge(country, few * (40 + 760 * power), (at, out, up) => {
      const low = Math.random();
      v.copy(out).multiplyScalar(random(0.25, 0.6 + 1.1 * power) * low).addScaledVector(up, random(0.05, (wet ? 0.55 : 0.3) + 0.6 * power) * (1.2 - low)).multiplyScalar(0.15 + 0.85 * s);
      this.puff(at, v, {
        size: s * (random(0.012, 0.03) + 0.078 * power), life: random(0.7, 1.4) + 1.3 * power * Math.random(), colour,
        opacity: wet ? 0.5 : 0.62, heat: wet ? 0 : Math.random() * 1.5 * power, drag: 2.8, fall: wet ? 0.7 : 0.25,
      });
    });
    if (!this.calm()) {
      this.aroundEdge(country, wet ? 20 * power : 6 + 170 * power, (at, out, up) => {
        // The biggest hits throw some of it clean off the planet.
        const fast = Math.random() < (power - 0.35) * 0.5 ? 2.1 : 1;
        v.copy(up).multiplyScalar(random(0.35, 0.55 + 0.9 * power) * fast).addScaledVector(out, random(0.05, 0.6) * fast).multiplyScalar(0.3 + 0.7 * s);
        this.rock(at, v, s * random(0.002, 0.006) + 0.012 * power * Math.random(), wet ? 0 : random(0.4, 1.3));
      });
      this.flash = 0.6 + 0.6 * power;
      this.flashSize = 0.12 * s + 1.1 * power * s;
      this.flashAt.copy(middle).multiplyScalar(1.02);
      this.flashSprite.material.uniforms.uColour.value.setRGB(...(wet ? [0.6, 0.85, 1] : [1, 0.5, 0.2]));
    }
    this.shock = { from: middle.clone(), age: 0, power: this.calm() ? power * 0.3 : power, wet, country };
    if (power > 0.6 && !this.calm()) this.veil = { age: 0, power: Math.min(1, (power - 0.35) * 1.5) };
    if (!wet) {
      this.scars[this.scarNumber++ % MAX_SCARS] = { at: middle.clone(), width: Math.sqrt(country.area / Math.PI) * 1.7 + 0.003, number, heat: 1 };
    }
  }

  // How far the passing shockwave has bounced a country into the air.
  hop(country) {
    if (!this.shock || country === this.shock.country || this.calm()) return 0;
    const { from, age, power } = this.shock;
    const distance = Math.acos(Math.min(1, Math.max(-1, this.scratch.fromArray(country.middle).applyQuaternion(country.turn).dot(from))));
    const t = age - distance / SHOCK_SPEED;
    // Anything directly underneath is pinned down.
    if (t < 0 || t > 1 || distance < Math.sqrt(this.shock.country.area / Math.PI) * 1.5) return 0;
    return 0.075 * power * Math.exp(-0.9 * distance) * Math.abs(Math.sin(t * 9.5)) * Math.exp(-4.5 * t);
  }
  scratch = new THREE.Vector3();

  update(dt, camera) {
    this.updatePuffs(dt);
    this.updateRocks(dt);
    const turn = this.globe.quaternion;

    if (this.shock) {
      const s = this.shock;
      s.age += dt;
      const distance = s.age * SHOCK_SPEED;
      const at = s.from.clone().applyQuaternion(turn);
      shared.uShock.value.set(at.x, at.y, at.z, distance);
      shared.uShockPower.value = s.power * 1.6 * Math.exp(-0.75 * distance) * (1 - THREE.MathUtils.smoothstep(distance, 2.4, 3.3));
      shared.uShockWet.value = s.wet ? 1 : 0;
      shared.uClear.value = Math.min(1, s.power * 2.5) * (1 - THREE.MathUtils.smoothstep(s.age, 4, 10));
      if (s.age > 10) this.shock = null;
    }
    if (this.veil) {
      const { age, power } = this.veil;
      this.veil.age += dt;
      shared.uVeil.value = power * THREE.MathUtils.smoothstep(age, 0.1, 1.3) * (1 - THREE.MathUtils.smoothstep(age, 3.5, 9));
      if (age > 9) this.veil = null;
    }
    this.scars.forEach((scar, i) => {
      scar.heat *= Math.exp(-0.35 * dt);
      const at = this.scratch.copy(scar.at).applyQuaternion(turn);
      shared.uScars.value[i].set(at.x, at.y, at.z, scar.width);
      shared.uScarInfo.value[i].set(scar.number, scar.heat);
    });

    this.flash *= Math.exp(-10 * dt);
    this.flashSprite.visible = this.flash > 0.01;
    if (this.flashSprite.visible) {
      this.flashSprite.position.copy(this.flashAt).applyQuaternion(turn);
      this.flashSprite.quaternion.copy(camera.quaternion);
      this.flashSprite.scale.setScalar(this.flashSize * (1.25 - 0.25 * this.flash));
      this.flashSprite.material.uniforms.uGlow.value = this.flash * 2;
    }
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
      look.setXYZW(n, p.size * (1 + p.grow * Math.sqrt(t)), p.opacity * Math.min(1, p.age * 14) * (1 - t) ** 1.3, p.heat * Math.exp(-7 * p.age), p.seed);
      colour.setXYZ(n, ...p.colour);
      this.puffs[n++] = p;
    }
    this.puffs.length = n;
    this.puffPoints.geometry.setDrawRange(0, n);
    this.puffPoints.visible = n > 0;
    if (n) for (const a of [position, look, colour]) a.needsUpdate = true;
  }

  updateRocks(dt) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const { heat } = this.pebbles.geometry.attributes;
    let n = 0;
    for (const r of this.rocks) {
      r.age += dt;
      r.velocity.addScaledVector(this.scratch.copy(r.at).normalize(), -GRAVITY * dt);
      r.at.addScaledVector(r.velocity, dt);
      if (r.age > 5) continue;
      if (r.at.lengthSq() < 0.94 || (r.at.lengthSq() < 1 && r.velocity.dot(r.at) < 0 && r.age > 0.15)) {
        if (r.size > 0.004) this.puff(r.at, new THREE.Vector3(), { size: r.size * 3, life: 0.5, opacity: 0.4 });
        continue;
      }
      r.heat *= Math.exp(-1.7 * dt);
      m.compose(r.at, q.setFromAxisAngle(r.axis, r.age * r.spin), scale.setScalar(r.size * Math.min(1, (5 - r.age) * 2)));
      this.pebbles.setMatrixAt(n, m);
      heat.setX(n, r.heat);
      this.rocks[n++] = r;
    }
    this.rocks.length = n;
    this.pebbles.count = n;
    this.pebbles.visible = n > 0;
    if (n) this.pebbles.instanceMatrix.needsUpdate = heat.needsUpdate = true;
  }
}
