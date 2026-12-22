// What pops up as the ripple goes by: something each country is fond of, and the odd food fight.
import * as THREE from 'three';
import { toVec } from './geo.js';
import { WAVE_SPEED } from './shaders.js';

const STAY = 5; // seconds a treat hangs about for
const LISTED = 6; // how many go in "What was that?"

// Just enough CSV: commas, quotes, and doubled quotes inside quotes.
export function parseCsv(text) {
  const rows = [[]];
  let [cell, quoted] = ['', false];
  const next = () => { rows.at(-1).push(cell); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') next();
    else if (c === '\n') { next(); rows.push([]); } else if (c !== '\r') cell += c;
  }
  if (cell || rows.at(-1).length) next();
  const [head, ...rest] = rows.filter((r) => r.length > 1);
  return rest.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i] ?? ''])));
}

const wikipedia = (title) => 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replaceAll(' ', '_'));
const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

export class Treats {
  constructor({ treats, fights, countries, layer, panel, canvas, camera, globe, calm, chime, splat, announce, onHit }) {
    Object.assign(this, { fights, countries, layer, panel, canvas, camera, globe, calm, chime, splat, announce, onHit });
    this.byCountry = Map.groupBy(treats, (t) => t.country);
    this.waiting = [];
    this.showing = [];
    this.throws = [];
    this.fight = null;
    this.lastFight = null;
    this.seen = new Map(); // so you get a different one next time
    this.spot = new THREE.Vector3();
    this.facing = new THREE.Vector3();
  }

  // Somewhere in the planet's own frame: the treat's own corner of the country, or its middle.
  spotOf(country, treat) {
    const place = treat?.place?.trim().split(/\s+/).map(Number);
    const at = place?.length === 2 && place.every(Number.isFinite) ? toVec(place[1], place[0]) : country.middle;
    return new THREE.Vector3().fromArray(at).applyQuaternion(country.turn);
  }

  // Where that is on screen, or null if it's round the back.
  onScreen(spot, height) {
    const p = this.spot.copy(spot).applyQuaternion(this.globe.quaternion);
    this.facing.copy(this.camera.position).sub(p).normalize();
    if (this.facing.dot(p) < 0.12) return null;
    p.multiplyScalar(1 + height).project(this.camera);
    return [((p.x + 1) / 2) * this.canvas.clientWidth, ((1 - p.y) / 2) * this.canvas.clientHeight];
  }

  pick(country) {
    const all = this.byCountry.get(country.name);
    if (!all) return null;
    const n = this.seen.get(country) ?? Math.floor(Math.random() * all.length);
    this.seen.set(country, n + 1);
    return all[n % all.length];
  }

  // A country has landed. Work out who the ripple will reach, and when.
  launch(lander) {
    this.clear();
    const from = this.spotOf(lander);
    const reach = 0.3 + 3.2 * lander.power;
    const size = Math.min(1, this.canvas.clientWidth / 1100);
    const most = Math.round((3 + 15 * lander.power) * (0.45 + 0.55 * size));
    const gap = 60 + 70 * size;
    const taken = [];
    const [words, map] = [this.panel.parentElement, document.querySelector('aside')].map((el) => el.getBoundingClientRect());
    const keepClear = [words, map];
    // On a wide screen, "What was that?" is about to fill the gap between the two.
    if (this.panel.open && words.left > this.canvas.clientWidth / 2) keepClear.push({ left: words.left, right: words.right, top: words.top, bottom: map.top });
    const tryOut = (country, delay) => {
      const treat = this.pick(country);
      if (!treat) return;
      const spot = this.spotOf(country, treat);
      const at = this.onScreen(spot, 0.05);
      const { clientWidth: w, clientHeight: h } = this.canvas;
      if (!at || at[0] < 40 || at[1] < 40 || at[0] > w - 40 || at[1] > h - 40) return;
      if (keepClear.some((r) => at[0] > r.left - 20 && at[0] < r.right + 20 && at[1] > r.top - 30 && at[1] < r.bottom + 40)) return;
      if (taken.some(([x, y]) => Math.abs(x - at[0]) < gap * 1.35 && Math.abs(y - at[1]) < gap)) return;
      taken.push(at);
      this.waiting.push({ country, treat, spot, delay });
    };

    tryOut(lander, 0.55);
    const reached = this.countries
      .filter((c) => c !== lander && this.byCountry.has(c.name))
      .map((c) => ({ c, angle: this.spotOf(c).angleTo(from) }))
      .filter(({ angle }) => angle < reach);
    this.startFight(reached, taken);
    // A few of the nearest, then a lucky dip from everyone else.
    const near = [...reached].sort((a, b) => a.angle - b.angle).slice(0, 3);
    for (const { c, angle } of [...near, ...shuffle(reached.filter((r) => !near.includes(r)))]) {
      if (this.waiting.length >= most) break;
      if (this.fight?.sides.some((s) => s.country === c)) continue;
      tryOut(c, 0.35 + angle / WAVE_SPEED);
    }
    this.waiting.sort((a, b) => a.delay - b.delay);
    this.list();
  }

  list() {
    const { panel } = this;
    const listed = this.waiting.slice(0, LISTED);
    panel.hidden = !listed.length;
    panel.querySelector('ul').replaceChildren(...listed.map(({ country, treat }) => {
      const item = document.createElement('li');
      const name = document.createElement(treat.wikipedia ? 'a' : 'strong');
      name.textContent = treat.treat;
      if (treat.wikipedia) Object.assign(name, { href: wikipedia(treat.wikipedia), target: '_blank', rel: 'noopener' });
      item.append(treat.emoji + ' ', name, (treat.what ? ': ' + treat.what : '') + ' (' + country.name + ')');
      return item;
    }));
    clearTimeout(this.telling);
    if (listed.length) {
      this.telling = setTimeout(() => this.announce('Popping up: '
        + listed.slice(0, 3).map(({ country, treat }) => treat.treat + ' from ' + country.name).join(', ')), 2500);
    }
  }

  clear() {
    clearTimeout(this.telling);
    this.layer.replaceChildren();
    this.waiting = [];
    this.showing = [];
    this.throws = [];
    this.fight = null;
    this.panel.hidden = true;
  }

  add(className, emoji, words) {
    const box = document.createElement('div');
    box.className = className;
    const picture = document.createElement('span');
    picture.textContent = emoji;
    box.append(picture);
    if (words) {
      const label = document.createElement('b');
      label.textContent = words;
      box.append(label);
    }
    this.layer.append(box);
    box.half = box.offsetWidth / 2 + 6;
    return box;
  }

  move(box, at, scale = 1, turn = 0) {
    box.style.visibility = at ? '' : 'hidden';
    if (at && box.className !== 'thrown') at[0] = Math.max(box.half, Math.min(this.canvas.clientWidth - box.half, at[0]));
    if (at) box.style.transform = 'translate(' + at[0].toFixed(1) + 'px,' + at[1].toFixed(1) + 'px) translate(-50%,-50%) scale(' + scale.toFixed(3) + ') rotate(' + turn.toFixed(2) + 'rad)';
  }

  // ---------- Food fights ----------

  startFight(reached, taken) {
    if (this.calm()) return;
    const possible = this.fights.map((f) => {
      const names = f.countries.split(';').map((n) => n.trim());
      const sides = reached.filter(({ c }) => names.includes(c.name))
        .map(({ c, angle }) => ({ country: c, angle, spot: this.spotOf(c) }))
        .filter(({ spot }) => this.onScreen(spot, 0));
      return { ...f, sides };
    }).filter((f) => f.sides.length > 1 && f.treat !== this.lastFight);
    this.lastFight = null;
    if (!possible.length) return;
    const fight = shuffle(possible)[0];
    this.lastFight = fight.treat; // not twice in a row
    fight.starts = 0.5 + Math.max(...fight.sides.map((s) => s.angle)) / WAVE_SPEED;
    fight.left = 14;
    fight.age = 0;
    fight.pause = 0;
    fight.middle = fight.sides.reduce((sum, s) => sum.add(s.spot), new THREE.Vector3()).normalize();
    for (const s of fight.sides) taken.push(this.onScreen(s.spot, 0.05));
    this.fight = fight;
  }

  updateFight(dt) {
    const f = this.fight;
    if (!f) return;
    f.age += dt;
    if (f.age < f.starts) return;
    if (!f.banner) f.banner = this.add('banner', f.emoji, f.caption);
    f.pause -= dt;
    if (f.left > 0 && f.pause <= 0) {
      const [from, to] = shuffle(f.sides);
      this.throws.push({ from, to, age: 0, time: 0.75 + Math.random() * 0.3, spin: 4 + Math.random() * 8, box: this.add('thrown', f.emoji) });
      f.left--;
      f.pause = 0.12 + Math.random() * 0.3;
    }
    const done = f.left <= 0 && !this.throws.length;
    if (done) f.over = (f.over ?? 0) + dt;
    const fade = Math.min(1, (f.age - f.starts) * 4) * (1 - Math.max(0, (f.over ?? 0) - 2.2) * 2);
    f.banner.style.opacity = Math.max(0, fade);
    this.move(f.banner, this.onScreen(f.middle, 0.3), 0.6 + 0.4 * Math.min(1, fade));
    if (fade <= 0 && done) { f.banner.remove(); this.fight = null; }
  }

  updateThrows(dt) {
    this.throws = this.throws.filter((t) => {
      t.age += dt;
      const u = t.age / t.time;
      if (u < 1) {
        const spot = t.from.spot.clone().lerp(t.to.spot, u).normalize();
        this.move(t.box, this.onScreen(spot, 0.02 + 0.75 * u * (1 - u)), 1, t.spin * u);
        return true;
      }
      if (!t.hit) { // splat
        t.hit = true;
        t.box.className = 'thrown splat';
        this.splat();
        this.onHit(t.to.country);
      }
      const s = (t.age - t.time) / 0.45;
      this.move(t.box, this.onScreen(t.to.spot, 0.02), 1 + 0.9 * Math.sqrt(s), t.spin);
      t.box.style.opacity = 1 - s;
      if (s < 1) return true;
      t.box.remove();
      return false;
    });
  }

  // ---------- Every frame ----------

  update(dt) {
    for (const w of this.waiting) w.delay -= dt;
    while (this.waiting.length && this.waiting[0].delay <= 0) {
      const { country, treat, spot } = this.waiting.shift();
      this.showing.push({ spot, age: 0, box: this.add('treat', treat.emoji, treat.treat), lean: Math.random() - 0.5 });
      if (this.onScreen(spot, 0)) this.chime(this.showing.length);
    }
    this.showing = this.showing.filter((s) => {
      s.age += dt;
      if (s.age > STAY) { s.box.remove(); return false; }
      const calm = this.calm();
      const up = calm ? 1 : 1 - Math.exp(-5 * s.age) * Math.cos(9 * s.age); // boing
      const going = Math.max(0, (s.age - STAY + 0.5) * 2);
      s.box.style.opacity = Math.min(1, s.age * 6) * (1 - going);
      this.move(s.box, this.onScreen(s.spot, 0.02 + 0.1 * up), calm ? 1 : Math.max(0.05, 0.2 + 0.8 * up) * (1 - 0.4 * going), calm ? 0 : s.lean * 0.5 * Math.sin(3 * s.age) * Math.exp(-0.6 * s.age));
      return true;
    });
    this.updateFight(dt);
    this.updateThrows(dt);
  }
}
