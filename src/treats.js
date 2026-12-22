// One country has dropped in on another. The visitor brings something, the host puts something
// out, the neighbours hear there's food, and now and then somebody starts throwing it.
import * as THREE from 'three';
import { Say } from './facts.js';
import { toVec } from './geo.js';

const STAY = 6; // seconds a treat hangs about for
const EARSHOT = 0.75; // how far away you can hear an argument about food, as an angle

// What each of them is doing with it. Nobody "puts out" a baby gorilla.
const LINES = {
  guest: { food: ' brought', other: ' showed off' },
  host: { food: ' put out', other: ' showed off' },
  neighbour: { food: ' popped round with', other: ' turned up with' },
};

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
    this.fought = new Set();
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

  pick(country, wantFood) {
    const all = this.byCountry.get(country.name) ?? [];
    const food = all.filter((t) => t.kind === 'food');
    const list = wantFood && food.length ? food : all;
    if (!list.length) return null;
    const n = this.seen.get(country) ?? Math.floor(Math.random() * list.length);
    this.seen.set(country, n + 1);
    return list[n % list.length];
  }

  get busy() { return Boolean(this.waiting.length || this.showing.length || this.fight); }

  launch({ guest, host, neighbours }) {
    this.clear();
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const size = Math.min(1, w / 1100);
    const edge = Math.min(90, w * 0.2);
    const [words, map] = [this.panel.parentElement, document.querySelector('aside')].map((el) => el.getBoundingClientRect());
    const keepClear = [words, map];
    // On a wide screen, the list is about to fill the gap between the two.
    if (this.panel.open && words.left > w / 2) keepClear.push({ left: words.left, right: words.right, top: words.top, bottom: map.top });
    const table = this.onScreen(this.spotOf(guest), 0.05) ?? [w / 2, h / 2];
    const taken = [];
    let delay = 0.2;

    const serve = (country, role, treat, nudge, optional = false) => {
      if (!treat) return false;
      const spot = this.spotOf(country, treat);
      const at = this.onScreen(spot, 0.05);
      if (!at) return false;
      // Budge up: if there's no room, try a bit further from the table. Guests and hosts always get a
      // seat, side by side, unless theirs comes from its own corner of a big country.
      const seated = nudge && Math.hypot(at[0] - table[0], at[1] - table[1]) < 100;
      const tries = seated
        ? [nudge, [nudge[0] * 1.5, nudge[1]], [nudge[0], nudge[1] + 135], [nudge[0], nudge[1] - 135]]
        : [1, 1.3, 1.7, 2.2].map((k) => [(at[0] - table[0]) * (k - 1), (at[1] - table[1]) * (k - 1)]);
      if (nudge && !seated) tries.push([table[0] + nudge[0] - at[0], table[1] + nudge[1] - at[1]]);
      const visible = tries.filter(([dx, dy]) => {
        const [x, y] = [at[0] + dx, at[1] + dy];
        if (x < edge || y < 60 || x > w - edge || y > h - 60) return false;
        return !keepClear.some((r) => x > r.left - edge && x < r.right + edge && y > r.top - 50 && y < r.bottom + 60);
      });
      const roomy = visible.find(([dx, dy]) => !taken.some(([x, y]) => Math.abs(x - at[0] - dx) < 90 + 130 * size && Math.abs(y - at[1] - dy) < 125));
      // The two it's all about have to be there, even if it's a squeeze.
      const fits = roomy ?? (nudge && !optional ? visible.at(-1) ?? tries.at(-1) : null);
      if (!fits) return false;
      taken.push([at[0] + fits[0], at[1] + fits[1]]);
      this.waiting.push({ country, treat, spot, nudge: fits, delay, line: Say(country) + LINES[role][treat.kind === 'food' ? 'food' : 'other'] });
      delay += 1.1;
      return true;
    };

    const gap = 75 + 65 * size;
    serve(guest, 'guest', this.pick(guest, true), [host ? -gap : 0, 0]);
    if (host) {
      serve(host, 'host', this.pick(host, true), [gap, 0]);
      serve(host, 'host', this.pick(host, false), [0, 135], true);
      let places = 2;
      for (const c of shuffle(neighbours)) if (places && serve(c, 'neighbour', this.pick(c, true))) places--;
    } else serve(guest, 'guest', this.pick(guest, false), [0, 135], true);

    this.startFight([guest, host, ...neighbours].filter(Boolean), guest, delay + STAY * 0.7);
    this.list(host ? 'On the table' : 'A picnic for one');
  }

  list(heading) {
    const { panel } = this;
    panel.hidden = !this.waiting.length;
    // Use whatever room there is above the flat map, and scroll if that isn't enough.
    const list = panel.querySelector('ul');
    requestAnimationFrame(() => {
      const room = document.querySelector('aside').getBoundingClientRect().top - (panel.getBoundingClientRect().top + 44);
      list.style.maxHeight = Math.max(150, room) + 'px';
    });
    panel.querySelector('summary').textContent = heading;
    list.replaceChildren(...this.waiting.map(({ treat, line }) => {
      const item = document.createElement('li');
      const name = document.createElement(treat.wikipedia ? 'a' : 'strong');
      name.textContent = treat.treat;
      if (treat.wikipedia) Object.assign(name, { href: wikipedia(treat.wikipedia), target: '_blank', rel: 'noopener' });
      item.append(line + ' ' + treat.emoji + ' ', name, treat.what ? ': ' + treat.what : '');
      return item;
    }));
    this.telling = setTimeout(() => this.announce(
      this.waiting.concat(this.showing).slice(0, 3).map(({ treat, line }) => line + ' ' + treat.treat).join('. ')), 600);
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

  add(className, emoji, words, line) {
    const box = document.createElement('div');
    box.className = className;
    const picture = document.createElement('span');
    picture.textContent = emoji;
    box.append(picture);
    if (line) {
      const small = document.createElement('small');
      small.textContent = line;
      box.append(small);
    }
    if (words) {
      const label = document.createElement('b');
      label.textContent = words;
      box.append(label);
    }
    this.layer.append(box);
    box.half = box.offsetWidth / 2 + 6;
    return box;
  }

  // Ties a treat to the spot it comes from, like a balloon.
  string() {
    const string = document.createElement('i');
    this.layer.append(string);
    return string;
  }

  tie(string, from, to, opacity) {
    string.hidden = !from || !to;
    if (string.hidden) return;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    string.style.height = Math.hypot(dx, dy).toFixed(1) + 'px';
    string.style.transform = 'translate(' + from[0].toFixed(1) + 'px,' + from[1].toFixed(1) + 'px) rotate(' + (Math.atan2(dy, dx) - Math.PI / 2).toFixed(3) + 'rad)';
    string.style.opacity = opacity;
  }

  move(box, at, scale = 1, turn = 0) {
    box.style.visibility = at ? '' : 'hidden';
    if (at && box.className !== 'thrown') at[0] = Math.max(box.half, Math.min(this.canvas.clientWidth - box.half, at[0]));
    if (at) box.style.transform = 'translate(' + at[0].toFixed(1) + 'px,' + at[1].toFixed(1) + 'px) translate(-50%,-50%) scale(' + scale.toFixed(3) + ') rotate(' + turn.toFixed(2) + 'rad)';
  }

  // ---------- Food fights ----------

  startFight(party, guest, starts) {
    if (this.calm()) return;
    const here = this.spotOf(guest);
    const possible = this.fights.map((f) => {
      const names = f.countries.split(';').map((n) => n.trim());
      // Somebody at the party has to start it. Anyone in earshot then joins in.
      const sides = !party.some((c) => names.includes(c.name)) ? [] : this.countries
        .filter((c) => names.includes(c.name))
        .map((c) => ({ country: c, spot: this.spotOf(c) }))
        .filter(({ country, spot }) => (party.includes(country) || spot.angleTo(here) < EARSHOT) && this.onScreen(spot, 0));
      return { ...f, sides };
    }).filter((f) => f.sides.length > 1);
    // Always the first time, then only now and again, so that it stays a surprise.
    const fight = shuffle(possible).find((f) => !this.fought.has(f.treat) || Math.random() < 0.35);
    if (!fight) return;
    this.fought.add(fight.treat);
    Object.assign(fight, { starts, left: 14, age: 0, pause: 0.6 });
    this.fight = fight;
  }

  updateFight(dt) {
    const f = this.fight;
    if (!f) return;
    f.age += dt;
    if (f.age < f.starts) return;
    if (!f.banner) f.banner = this.add('banner', '', f.caption, f.sides.map((s) => s.country.name).join(' v '));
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
    // Well above the action, so that you can see who's throwing what.
    const seen = f.sides.map((s) => this.onScreen(s.spot, 0)).filter(Boolean);
    const text = this.panel.parentElement.getBoundingClientRect();
    const ceiling = text.left < this.canvas.clientWidth / 2 ? text.bottom + 45 : 70; // on a phone, the text is up there
    const at = seen.length && [seen.reduce((sum, p) => sum + p[0], 0) / seen.length, Math.max(ceiling, Math.min(...seen.map((p) => p[1])) - 150)];
    this.move(f.banner, at || null, 0.6 + 0.4 * Math.min(1, fade));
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
      const { treat, line, spot, nudge } = this.waiting.shift();
      this.showing.push({ treat, line, spot, nudge, age: 0, string: this.string(), box: this.add('treat', treat.emoji, treat.treat, line), lean: Math.random() - 0.5 });
      if (this.onScreen(spot, 0)) this.chime(this.showing.length);
    }
    this.showing = this.showing.filter((s) => {
      s.age += dt;
      if (s.age > STAY) { s.box.remove(); s.string.remove(); return false; }
      const calm = this.calm();
      const up = calm ? 1 : 1 - Math.exp(-5 * s.age) * Math.cos(9 * s.age); // boing
      const going = Math.max(0, (s.age - STAY + 0.5) * 2);
      s.box.style.opacity = Math.min(1, s.age * 6) * (1 - going);
      const at = this.onScreen(s.spot, 0.02 + 0.06 * up);
      if (at) { at[0] += s.nudge[0] * Math.min(1.1, up); at[1] += s.nudge[1] * Math.min(1.1, up); }
      this.tie(s.string, this.onScreen(s.spot, 0.006), at, s.box.style.opacity);
      this.move(s.box, at, calm ? 1 : Math.max(0.05, 0.2 + 0.8 * up) * (1 - 0.4 * going), calm ? 0 : s.lean * 0.5 * Math.sin(3 * s.age) * Math.exp(-0.6 * s.age));
      return true;
    });
    this.updateFight(dt);
    this.updateThrows(dt);
  }
}
