// What happens after a landing, one thing at a time: the wobble, then the camera swoops in while
// the flat map's version floats over, then a brass tack goes in and it sags to its real size, then you
// get the truth, then the camera pulls back and the party starts.
import * as THREE from 'three';
import { SAG_SECONDS } from './balloon.js';

const SWOOP = 1; // seconds, each way
// How far the camera leans back, so that you see the slab and not just its lid. Less for the party.
const TILT = 0.62;
const PARTY_TILT = 0.3;
const FIB = 2; // seconds to enjoy the balloon, unless somebody taps
// Seconds for the tack to go in. Slower when there's a balloon, so that you see it coming.
const TACK = 0.21;
const SLOW_TACK = 0.5;

const smooth = (t) => t * t * t * (t * (6 * t - 15) + 10);
const clamp = THREE.MathUtils.clamp;

export class Visit {
  constructor({ box, canvas, camera, globe, calm, edgeOf, middleOf, balloon, onTack, onDone, onParty }) {
    Object.assign(this, { box, canvas, camera, globe, calm, edgeOf, middleOf, balloon, onTack, onDone, onParty });
    this.card = box.querySelector('.card');
    this.tags = { guest: box.querySelector('.guest'), host: box.querySelector('.host') };
    this.now = null;
    this.close = 0; // how far in the camera has swooped, 0 to 1
    this.back = 0; // how far it has stepped back again, to get the whole party in
    this.at = new THREE.Vector3(0, 0, 1);
    this.distance = 1;
  }

  // `words` and `truth` go on the card. With a balloon, the truth has to wait until it has gone down.
  start({ guest, host, title, words, truth = '', fact, quiet, balloon }) {
    this.clear();
    this.back = 0;
    const size = (c) => Math.sqrt(c.area / Math.PI);
    const narrow = Math.min(1, this.canvas.clientWidth / this.canvas.clientHeight);
    // Get both of them in the picture, unless one is so big that you'd lose the other.
    const puffed = balloon ? Math.sqrt(balloon.guestStretch / balloon.hostStretch) : 1;
    const span = Math.max(size(guest) * Math.max(1, puffed * 0.8), host ? Math.min(size(host), size(guest) * 5) : 0);
    this.distance = clamp((span * 8.5) / narrow, 0.32, 2.4);
    this.at.copy(this.middleOf(guest));
    const swoop = this.calm() ? 0.5 : 0.8 + 0.5 * guest.power;
    const tack = swoop + (this.calm() ? 0 : SWOOP);
    // You've had time to read the rest while the balloon was up.
    const toRead = (balloon ? truth : title + ' ' + words + ' ' + truth).split(' ').length;
    const read = 1.1 + 0.135 * toRead;
    this.now = {
      guest, host, title, words, truth, fact, quiet, balloon, t: 0, swoop, tack, read, pop: tack, told: tack, leave: tack + read,
      floating: false, pinned: false, popped: !balloon, truthful: !balloon, left: false, partied: false,
    };
    if (balloon) this.popAt(tack + FIB);
  }

  popAt(pop) {
    const { now } = this;
    now.pop = pop;
    now.told = pop + (this.calm() ? 0 : SLOW_TACK + SAG_SECONDS);
    now.leave = now.told + now.read;
  }

  // Is the fact up, or about to be? Then nothing else should be grabbing attention.
  get quiet() { return Boolean(this.now) && !this.now.left; }

  // Somebody wants to get on: pop the balloon, or let it all out at once, or hurry the fact along, or give them the camera back.
  skip() {
    const { now } = this;
    if (!this.quiet) this.goHome();
    else if (!now.popped) this.popAt(Math.min(now.pop, Math.max(now.t, now.tack + 0.5))); // not before you can see it
    else if (now.balloon && now.t < (now.truthful ? now.told : now.pop) + 0.8) return; // a double tap shouldn't lose the joke
    else if (!now.truthful) {
      this.balloon.finish();
      now.told = now.t;
      now.leave = now.told + now.read;
    } else now.t = Math.max(now.t, now.leave);
  }

  goHome() {
    if (this.now) this.now.over = true;
  }

  clear() {
    this.now = null;
    this.box.hidden = true;
    this.box.className = '';
    this.balloon.clear();
    clearTimeout(this.tidying);
  }

  update(dt) {
    const { now } = this;
    const inside = now && !this.calm() && now.t >= now.swoop && !now.over;
    this.close = clamp(this.close + (inside ? dt : -dt) / SWOOP, 0, 1);
    if (this.close === 0) this.back = 0;
    else if (now?.left) this.back = Math.min(1, this.back + dt / SWOOP);
    if (!now) return;
    now.t += dt;
    if (now.balloon) {
      // Off the map as the camera swoops, so that it gets there in time for the card.
      if (!now.floating && now.t >= now.swoop) {
        now.floating = true;
        this.box.hidden = false;
        this.box.className = 'floating';
        this.balloon.start(now.balloon);
      }
      this.balloon.update(dt, this.underfoot(now.guest), this.toScreen(now.guest));
    }
    if (!now.pinned && now.t >= now.tack && now.t < now.leave) this.pin();
    if (!now.popped && now.t >= now.pop) {
      now.popped = true;
      this.box.classList.replace('waiting', 'popped');
      this.balloon.pop(SLOW_TACK);
      this.onTack(this.calm() ? TACK : SLOW_TACK);
    }
    if (!now.truthful && now.t >= now.told) {
      now.truthful = true;
      this.box.classList.add('truthful');
    }
    if (now.pinned && !now.left) this.placeTags();
    if (!now.left && now.t >= now.leave) {
      now.left = true;
      this.onDone(now);
      this.box.classList.add('leaving');
      this.tidying = setTimeout(() => { this.box.hidden = true; }, 600);
    }
    if (!now.partied && now.t >= now.leave + (this.calm() ? 0.2 : 0.4 * SWOOP)) {
      now.partied = true;
      this.onParty(now);
    }
  }

  // Swing the camera from wherever it is to just beside the visitor.
  aim() {
    if (this.close <= 0) return;
    const { camera } = this;
    const ground = this.at.clone().applyQuaternion(this.globe.quaternion);
    const north = new THREE.Vector3(0, 1, 0).addScaledVector(ground, -ground.y);
    if (north.lengthSq() < 1e-4) north.set(0, 0, -1);
    north.normalize();
    const b = smooth(this.back);
    const distance = THREE.MathUtils.lerp(this.distance, clamp(this.distance * 1.75, 0.6, 2.6), b);
    const tilt = THREE.MathUtils.lerp(TILT, PARTY_TILT, b);
    // Look a little below it, to leave room for the card.
    const target = ground.clone().addScaledVector(north, -0.085 * distance * (1 - b));
    const from = target.clone()
      .addScaledVector(ground, Math.cos(tilt) * distance)
      .addScaledVector(north, -Math.sin(tilt) * distance);
    const facing = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(from, target, north));
    const e = smooth(this.close);
    camera.position.lerp(from, e);
    camera.quaternion.slerp(facing, e);
  }

  project(spot) {
    const p = spot.applyQuaternion(this.globe.quaternion);
    if (this.camera.position.clone().sub(p).dot(p) < 0) return null;
    p.multiplyScalar(1.006).project(this.camera);
    return [((p.x + 1) / 2) * this.canvas.clientWidth, ((1 - p.y) / 2) * this.canvas.clientHeight];
  }

  edges(country) {
    return this.edgeOf(country, 60).map((spot) => this.project(spot)).filter(Boolean);
  }

  // Where a country's middle is on screen, then how far a radian east and north would take you.
  underfoot(country) {
    const middle = new THREE.Vector3().fromArray(country.middle);
    const east = new THREE.Vector3(0, 1, 0).cross(middle).normalize();
    const north = middle.clone().cross(east);
    const step = 0.01;
    const [at, e, n] = [null, east, north].map((way) =>
      this.project((way ? middle.clone().addScaledVector(way, step) : middle.clone()).normalize().applyQuaternion(country.turn)));
    return at && e && n && [...at, ...[e, n].flatMap(([x, y]) => [(x - at[0]) / step, (y - at[1]) / step])];
  }

  // Takes any point of a country, as it was at home, to where it is on screen now.
  toScreen({ mesh }) {
    return new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).multiply(mesh.matrixWorld);
  }

  pin() {
    const { now, card } = this;
    now.pinned = true;
    const [title, words, truth] = card.querySelectorAll('p');
    title.textContent = now.title;
    truth.textContent = now.truth;
    truth.hidden = !now.truth;
    // Names are in the same colours as the outlines.
    words.replaceChildren(now.words);
    for (const [who, country] of [['guest', now.guest], ['host', now.host]]) {
      if (!country) continue;
      for (const node of [...words.childNodes]) {
        const i = node.nodeType === Node.TEXT_NODE ? node.data.indexOf(country.name) : -1;
        if (i < 0) continue;
        const name = document.createElement('b');
        name.className = who;
        name.textContent = country.name;
        node.replaceWith(node.data.slice(0, i), name, node.data.slice(i + country.name.length));
      }
    }
    this.box.hidden = false;
    this.box.className = (this.calm() ? 'calm ' : '') + (now.balloon ? 'waiting' : 'pinned');
    this.placeTags();
    this.placeCard();
    if (!now.balloon) this.onTack(TACK);
  }

  // Just below the visitor, wherever that has ended up on screen.
  placeCard() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const { offsetWidth, offsetHeight } = this.card;
    const middle = this.project(this.at.clone()) ?? [w / 2, h / 2];
    const bottom = Math.max(...this.edges(this.now.guest).map(([, y]) => y), middle[1]);
    this.card.style.left = clamp(middle[0] - offsetWidth / 2, 12, w - offsetWidth - 12) + 'px';
    this.card.style.top = clamp(bottom + 44, h * 0.3, h - offsetHeight - 16) + 'px';
  }

  placeTags() {
    const { now, tags } = this;
    const { clientWidth: w } = this.canvas;
    const spots = {};
    for (const who of ['guest', 'host']) {
      const country = now[who];
      tags[who].hidden = !country;
      if (!country) continue;
      tags[who].textContent = country.name;
      const top = this.edges(country).reduce((best, p) => (p[1] < best[1] ? p : best), [w / 2, Infinity]);
      const half = tags[who].offsetWidth / 2 + 10;
      spots[who] = [clamp(top[0], half, w - half), Math.max(64, top[1] - 12)];
    }
    if (spots.host && Math.abs(spots.host[1] - spots.guest[1]) < 50) spots.host[1] = spots.guest[1] - 52 < 64 ? spots.guest[1] + 52 : spots.guest[1] - 52;
    for (const [who, [x, y]] of Object.entries(spots)) {
      tags[who].style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-100%)';
    }
  }
}
