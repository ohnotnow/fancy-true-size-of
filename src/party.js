// One country has dropped in on another. Food gets thrown. Everybody at the party is either the
// visitor, the host, or a neighbour, and whatever happens is about what they brought.
//
// The food stays on the table afterwards: tap it to throw it, or tap its name for a card about it.
import * as THREE from 'three';
import * as banter from './banter.js';
import { say } from './facts.js';
import { toVec } from './geo.js';
import * as scenes from './scenes.js';
import { Thief } from './thief.js';

const FLIGHT = 0.62; // seconds for food to get across the room

// Its picture, or its emoji if there isn't one. As big as the letters round it, like an emoji.
export function pictureOf(treat) {
  if (!treat.picture) return treat.emoji;
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.className = 'treat';
  img.addEventListener('error', () => img.replaceWith(treat.emoji), { once: true });
  img.src = 'pictures/' + treat.picture + '.webp';
  return img;
}

// Where to read more, if there's a real page.
export const readMore = ({ wikipedia }) => (wikipedia
  ? 'https://en.wikipedia.org/wiki/' + encodeURIComponent(wikipedia.replaceAll(' ', '_')) : null);

const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
const random = (from, to) => from + Math.random() * (to - from);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Where everyone sits, around the two countries in the middle. The last is for showing off.
const SEATS = [[-1, -0.75], [1, -0.75], [-0.9, 0.7], [0.9, 0.7], [0, -1.35]];

// Where the bites go, across and down, and how big they are. All as percentages.
const BITES = [[88, 22, 27], [90, 62, 29], [58, 20, 30], [55, 78, 32], [24, 45, 45]];

export class Party {
  constructor({ treats, fights, truces, layer, caption, panel, card, canvas, camera, globe, calm, sounds, announce, onHit }) {
    Object.assign(this, { fights, layer, caption, panel, card, canvas, camera, globe, calm, sounds, announce, onHit });
    this.byCountry = Map.groupBy(treats, (t) => t.country);
    this.truces = new Map(truces.map((t) => [[t.one, t.other].sort().join('|'), t.how]));
    this.seen = new Map();
    this.last = null; // what happened at the last party
    this.next = null; // set this to choose what happens at the next one
    this.taught = 0; // how many times we've said that you can throw things
    this.scratch = new THREE.Vector3();
    this.facing = new THREE.Vector3();
    // A tap anywhere off the card puts it away.
    card.addEventListener('click', (e) => { if (e.target === card) card.close(); });
    card.querySelector('button').addEventListener('click', () => card.close());
    this.reset();
  }

  reset() {
    this.items = [];
    this.flying = [];
    this.bits = [];
    this.script = [];
    this.clock = 0;
    this.guest = null;
    this.fighting = null;
    this.thief = null;
  }

  // 'quiet' means there's a real war or occupation between them: compare sizes and leave it there.
  // 'share' means they can come to the same party, but nobody throws anything at the other.
  between(a, b) { return this.truces.get([a.name, b.name].sort().join('|')) ?? null; }

  get active() { return this.guest !== null; }
  get busy() { return this.script.length > 0 || Boolean(this.fighting || this.thief); }

  // ---------- Who's coming, and what they're bringing ----------

  menu(country, kind = 'food') {
    const all = this.byCountry.get(country.name) ?? [];
    const right = all.filter((t) => t.kind === kind);
    return right.length || kind === 'other' ? right : all;
  }

  // Something you haven't had yet, if possible.
  choose(list) {
    const least = Math.min(...list.map((t) => this.seen.get(t) ?? 0));
    const treat = pick(list.filter((t) => (this.seen.get(t) ?? 0) === least));
    if (treat) this.seen.set(treat, least + 1);
    return treat;
  }

  // Is there something here worth arguing about? A famous rivalry, or two of them with the same idea.
  findRow(hosts, everyone) {
    const pairs = hosts.flatMap((a) => everyone.filter((b) => b !== a && !this.between(a, b)).map((b) => [a, b]));
    const famous = this.fights.flatMap((f) => {
      const sides = f.countries.split(';');
      return pairs.filter(([a, b]) => sides.includes(a.name) && sides.includes(b.name)).flatMap(([a, b]) => {
        const [ta, tb] = [a, b].map((c) => this.menu(c).find((t) => t.mood === 'fight'));
        return ta && tb ? [{ a, b, ta, tb, words: [f.caption], famous: true }] : [];
      });
    });
    if (famous.length) return pick(famous);
    const matches = pairs.flatMap(([a, b]) => this.menu(a).flatMap((ta) => this.menu(b)
      .filter((tb) => ta.mood !== 'share' && tb.mood !== 'share' && banter.kindOf(ta) && banter.kindOf(ta) === banter.kindOf(tb))
      .map((tb) => ({ a, b, ta, tb, tired: (this.seen.get(ta) ?? 0) + (this.seen.get(tb) ?? 0) }))));
    if (!matches.length) return null;
    const freshest = Math.min(...matches.map((m) => m.tired));
    const row = pick(matches.filter((m) => m.tired === freshest));
    return { ...row, words: banter.challenge(row.b, banter.kindOf(row.tb)) };
  }

  start({ guest, host, neighbours }) {
    this.clear();
    this.table = null;
    this.guest = guest;
    const wide = this.canvas.clientWidth > this.canvas.clientHeight;
    this.wide = wide;
    const invited = shuffle(neighbours.filter((n) => this.byCountry.has(n.name) && ![guest, host].some((c) => this.between(n, c) === 'quiet')));
    const main = [host, guest].filter(Boolean);
    const row = host ? this.findRow(main, [...main, ...invited]) : null;

    // Keep the numbers down, but make sure whoever is itching for a fight gets in.
    const crashers = [...new Set([...(row && !main.includes(row.b) ? [row.b] : []), ...invited])].slice(0, wide ? 2 : 1).reverse();
    const food = new Map();
    if (row) for (const [c, t] of [[row.a, row.ta], [row.b, row.tb]]) { food.set(c, t); this.seen.set(t, (this.seen.get(t) ?? 0) + 1); }
    for (const c of [...main, ...crashers]) if (!food.has(c)) food.set(c, this.choose(this.menu(c)));

    const seats = this.seatEveryone([...main, ...crashers], food);
    const beat = this.calm() ? 1.6 : 1.1;
    let t = 0;
    const then = (wait, act) => { t += wait; this.script.push({ at: t, act }); };
    const everyone = [];
    const enter = (country, words, wait) => {
      const treat = food.get(country);
      if (!treat) return null;
      const item = { country, treat, seat: seats.get(country) };
      everyone.push(item);
      then(wait, () => { this.tell(words(country, treat)); this.serve(item); });
      return item;
    };

    enter(guest, banter.arrives, 0);
    if (host) enter(host, banter.hosts, beat);
    crashers.forEach((c) => enter(c, banter.gatecrashes, beat));

    if (!host) {
      const second = this.choose((this.byCountry.get(guest.name) ?? []).filter((x) => x !== food.get(guest)));
      if (second) {
        const item = { country: guest, treat: second, seat: seats.get(guest) ? 0 : 1 };
        everyone.push(item);
        then(beat, () => { this.tell(second.kind === 'food' ? banter.hosts(guest, second) : banter.showsOff(guest, second)); this.serve(item); });
      }
      then(beat * 1.3, () => this.tell(banter.alone(guest)));
    } else {
      const [a, b] = row ? [row.a, row.b].map((c) => everyone.find((i) => i.country === c))
        : [everyone[1], everyone.at(-1) === everyone[1] ? everyone[0] : everyone.at(-1)];
      const edible = everyone.filter((i) => i.treat.kind === 'food');
      const rivals = edible.includes(a) && edible.includes(b) && !this.between(a.country, b.country);
      const truce = everyone.some((i) => everyone.some((j) => this.between(i.country, j.country)));
      const able = scenes.possible({ edible, everyone, rivals, truce, calm: this.calm() });
      const scene = able.includes(this.next) ? this.next : scenes.choose(able, { famous: row?.famous, last: this.last });
      this.next = null;
      this.last = scene;
      scenes.SCENES[scene]?.({ party: this, then, beat, a, b, edible, everyone, challenge: row ? row.words : banter.challenge(b?.country ?? host) });

      const marvel = this.choose(this.menu(host, 'other')) ?? this.choose(this.menu(guest, 'other'));
      if (marvel && (wide || everyone.length < 3) && Math.random() < 0.65) {
        const owner = this.menu(host, 'other').includes(marvel) ? host : guest;
        const item = { country: owner, treat: marvel, seat: wide ? 4 : [0, 1, 2, 3].find((s) => !everyone.some((i) => i.seat === s)) };
        everyone.push(item);
        then(beat * 1.3, () => { this.tell(banter.showsOff(owner, marvel)); this.serve(item); });
      }
    }
    if (this.taught < 3) then(2.2, () => { this.tell(banter.hint()); this.taught++; });
    then(3.2, () => this.tell([]));

    this.list(everyone, host);
  }

  // Everyone sits as near as they can to where they live, so that the strings don't tangle.
  seatEveryone(people, food) {
    this.table = this.spotOf(this.guest);
    const [cx, cy] = this.onScreen(this.table) ?? [0, 0];
    const homes = people.map((c) => {
      const at = this.onScreen(this.spotOf(c, food.get(c))) ?? [cx, cy];
      const [x, y] = [at[0] - cx, at[1] - cy];
      const far = Math.max(1, Math.hypot(x, y) / 60);
      return [x / far / 60, y / far / 60];
    });
    let best = null;
    const attempt = (chosen, cost) => {
      if (best && cost >= best.cost) return;
      if (chosen.length === people.length) { best = { chosen, cost }; return; }
      for (let s = 0; s < 4; s++) {
        if (chosen.includes(s)) continue;
        const [x, y] = homes[chosen.length];
        attempt([...chosen, s], cost + Math.hypot(SEATS[s][0] - x, SEATS[s][1] - y));
      }
    };
    attempt([], 0);
    return new Map(people.map((c, i) => [c, best.chosen[i]]));
  }

  // The same thing for anyone who can't see it, or wants to read it later.
  list(everyone, host) {
    this.panel.hidden = !everyone.length;
    this.panel.open = false;
    this.panel.querySelector('summary').textContent = host ? 'Who brought what?' : 'What was in the picnic?';
    this.panel.querySelector('ul').replaceChildren(...everyone.map(({ country, treat }) => {
      const item = document.createElement('li');
      item.append(pictureOf(treat), ' ', this.nameOf(treat, country), ': ' + treat.what + ' (' + country.name + ')');
      return item;
    }));
    clearTimeout(this.telling);
    this.telling = setTimeout(() => this.announce(everyone.map(({ country, treat }) => country.name + ' brought ' + treat.treat + ', ' + treat.what).join('. ')), 800);
  }

  // Its name, which you can tap to find out about it.
  nameOf(treat, country) {
    const button = document.createElement('button');
    Object.assign(button, { type: 'button', className: 'name', textContent: treat.treat });
    button.addEventListener('click', () => this.show(treat, country));
    return button;
  }

  show(treat, country) {
    const { card } = this;
    card.querySelector('.picture').replaceChildren(pictureOf(treat));
    card.querySelector('h2').textContent = treat.treat;
    card.querySelector('.what').textContent = treat.what[0].toUpperCase() + treat.what.slice(1);
    card.querySelector('.from').textContent = 'From ' + say(country);
    const link = card.querySelector('a');
    const more = readMore(treat);
    link.hidden = !more;
    if (more) link.href = more;
    card.showModal();
    this.sounds.wake();
    this.sounds.chime(4);
  }

  // Everybody out. `gently` lets it fade rather than vanish.
  clear(gently = false) {
    clearTimeout(this.telling);
    clearTimeout(this.tidying);
    this.reset();
    this.tell([]);
    this.panel.hidden = !gently || this.panel.hidden;
    if (!gently) { this.layer.replaceChildren(); this.layer.className = ''; return; }
    this.layer.className = 'leaving';
    this.tidying = setTimeout(() => { this.layer.replaceChildren(); this.layer.className = ''; }, 450);
  }

  tell(words, loud = false) {
    this.caption.replaceChildren(...words.map((w) => {
      if (typeof w === 'string') return w;
      const b = document.createElement('b');
      b.textContent = w.treat;
      return b;
    }));
    this.caption.hidden = !words.length;
    this.caption.className = loud ? 'loud' : '';
    // Start the little hop again from the beginning.
    this.caption.style.animation = 'none';
    void this.caption.offsetWidth;
    this.caption.style.animation = '';
  }

  // ---------- Where things are ----------

  // In the planet's own frame: the treat's own corner of the country, or its middle.
  spotOf(country, treat) {
    const place = treat?.place?.trim().split(/\s+/).map(Number);
    const at = place?.length === 2 && place.every(Number.isFinite) ? toVec(place[1], place[0]) : country.middle;
    return new THREE.Vector3().fromArray(at).applyQuaternion(country.turn);
  }

  onScreen(spot) {
    const p = this.scratch.copy(spot).applyQuaternion(this.globe.quaternion);
    this.facing.copy(this.camera.position).sub(p).normalize();
    if (this.facing.dot(p) < 0.06) return null;
    p.multiplyScalar(1.006).project(this.camera);
    return [((p.x + 1) / 2) * this.canvas.clientWidth, ((1 - p.y) / 2) * this.canvas.clientHeight];
  }

  seatAt(seat) {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const table = this.onScreen(this.table) ?? [w / 2, h / 2];
    const [x, y] = SEATS[seat];
    const across = this.wide ? Math.min(270, w * 0.2) : w * 0.27;
    const down = this.wide ? Math.min(200, h * 0.22) : 92;
    return [table[0] + x * across, table[1] + y * down];
  }

  // ---------- Food ----------

  serve(item) {
    const { country, treat } = item;
    this.table ??= this.spotOf(this.guest);
    const box = document.createElement('div');
    box.className = 'item';
    const food = document.createElement('button');
    food.type = 'button';
    food.className = 'food';
    food.append(pictureOf(treat));
    food.setAttribute('aria-label', (treat.kind === 'food' ? 'Throw the ' : 'Twirl the ') + treat.treat);
    food.addEventListener('click', () => this.play(item));
    const label = document.createElement('div');
    label.className = 'label';
    const from = document.createElement('small');
    from.textContent = country.name;
    const what = document.createElement('p');
    what.textContent = treat.what;
    label.append(from, this.nameOf(treat, country), what);
    box.append(food, label);
    const string = document.createElement('i');
    this.layer.append(string, box);
    Object.assign(item, {
      box, food, label, string, spot: this.spotOf(country, treat), age: 0, landed: this.calm(),
      x: 0, y: 0, vx: 0, vy: 0, turn: 0, spin: 0, squash: 0, squashing: 0, sway: Math.random() * 6,
    });
    this.items.push(item);
    if (!this.calm()) this.sounds.whoosh();
  }

  // Thump. Everything else on the table jumps.
  arrive(item) {
    item.landed = true;
    item.squashing = 9;
    const [x, y] = this.seatAt(item.seat);
    for (const other of this.items) {
      if (other === item || !other.landed) continue;
      const [ox, oy] = this.seatAt(other.seat);
      const far = Math.hypot(ox - x, oy - y) || 1;
      this.knock(other, ((ox - x) / far) * 190, ((oy - y) / far) * 120 - 130);
    }
    this.sounds.chime(this.items.length);
    this.onHit(this.guest, 0.12);
  }

  knock(item, vx, vy) {
    item.vx += vx;
    item.vy += vy;
    item.spin += random(-9, 9);
  }

  // A tap. You get to join in.
  play(item) {
    if (!item.landed || item.gone) return;
    this.sounds.wake();
    if (item.treat.kind !== 'food') { // too precious to throw, but it'll do you a twirl
      item.spin += 26;
      item.vy -= 420;
      this.sounds.chime(Math.floor(Math.random() * 8));
      return;
    }
    const others = this.items.filter((i) => i !== item && i.landed && !i.gone && i.country !== item.country);
    if (!others.length || (!this.calm() && Math.random() < 0.15)) { this.throwAtYou(item); return; }
    const target = pick(others);
    const gently = Boolean(this.between(item.country, target.country)) || this.calm();
    this.throwFood(item, target, { gently, answer: !gently && target.treat.kind === 'food' });
  }

  projectile(item) {
    const box = document.createElement('span');
    box.append(pictureOf(item.treat));
    this.layer.append(box);
    item.squashing = -7;
    item.vy += 60;
    this.sounds.whoosh();
    return box;
  }

  throwFood(from, to, { gently = false, answer = false, hush = false } = {}) {
    if (!from?.box || !to?.box) return;
    this.flying.push({ from, to, gently, answer, hush, age: 0, time: FLIGHT * random(0.85, 1.2) * (gently ? 1.3 : 1), arc: random(90, 210), spin: gently ? 0.6 : random(-9, 9), box: this.projectile(from) });
  }

  // Straight out of the screen, and down the glass.
  throwAtYou(from) {
    if (!from?.box || this.calm()) return;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.flying.push({ from, glass: [w * (this.wide ? random(0.2, 0.5) : random(0.35, 0.65)), h * random(0.25, 0.45)], age: 0, time: 0.5, arc: 0, spin: random(-4, 4), box: this.projectile(from) });
  }

  say(item, words, milliseconds = 1000) {
    if (!item.box) return;
    item.box.querySelector('q')?.remove();
    const bubble = document.createElement('q');
    bubble.textContent = words;
    item.box.append(bubble);
    setTimeout(() => bubble.remove(), milliseconds);
  }

  // ---------- Getting eaten, and getting pinched ----------

  get mouthfuls() { return BITES.length; }

  bite(item) {
    if (!item.box) return;
    item.bites = (item.bites ?? 0) + 1;
    item.gone = item.bites >= BITES.length;
    item.food.style.mask = BITES.slice(0, item.bites).map(([x, y, r]) => 'radial-gradient(circle at ' + x + '% ' + y + '%, transparent ' + r + '%, #000 ' + (r + 1) + '%)').join(',');
    item.food.style.maskComposite = 'intersect';
    item.squashing += 5;
    this.crumbs(item.at, item.treat, 3);
    this.sounds.munch();
  }

  steal(item) {
    if (!item.box) return;
    const { clientWidth: w } = this.canvas;
    this.sounds.wriggle();
    this.thief = new Thief({
      layer: this.layer, item, loot: pictureOf(item.treat), way: item.at[0] < w / 2 ? -1 : 1, size: this.wide ? 1 : 0.7,
      onGrab: () => { item.gone = true; this.sounds.gulp(); this.say(item, banter.retort()); },
    });
  }

  // There's always another one, so that you never run out of things to throw.
  restock(item) {
    if (!item.box) return;
    Object.assign(item, { gone: false, bites: 0, squash: 0, squashing: 11 });
    item.food.style.mask = '';
    this.sounds.chime(3);
  }

  crumbs(at, treat, count) {
    for (let i = 0; i < count && this.bits.length < 60; i++) {
      const box = document.createElement('span');
      box.className = 'crumb';
      box.append(pictureOf(treat));
      this.layer.append(box);
      const angle = Math.random() * Math.PI * 2;
      this.bits.push({ box, x: at[0], y: at[1], vx: Math.cos(angle) * random(80, 330), vy: Math.sin(angle) * random(80, 260) - 170, age: 0, spin: random(-9, 9) });
    }
  }

  // ---------- Every frame ----------

  put(box, x, y, { scale = 1, tall = 1, turn = 0, opacity = 1 } = {}) {
    box.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%) rotate(' + turn.toFixed(3) + 'rad) scale(' + (scale / tall).toFixed(3) + ',' + (scale * tall).toFixed(3) + ')';
    box.style.opacity = opacity;
  }

  update(dt) {
    if (!this.active || this.card.open) return; // hold the party while you read
    this.clock += dt;
    while (this.script.length && this.script[0].at <= this.clock) this.script.shift().act();
    if (!this.items.length) return;
    const { clientWidth: w, clientHeight: h } = this.canvas;

    const f = this.fighting;
    if (f && (f.wait -= dt) <= 0) {
      // It starts with the two of them. Then everybody piles in.
      const all = this.items.filter((i) => i.landed && !i.gone && i.treat.kind === 'food');
      const pairs = all.flatMap((a) => all.filter((b) => a.country !== b.country && !this.between(a.country, b.country)).map((b) => [a, b]));
      const main = Math.random() < (f.thrown < 6 ? 1 : 0.45) || !pairs.length;
      const [from, to] = main ? (f.thrown % 2 ? [f.a, f.b] : [f.b, f.a]) : pick(pairs);
      if (f.thrown === f.splat) this.throwAtYou(from);
      else this.throwFood(from, to);
      f.wait = f.thrown < 4 ? 0.24 : random(0.07, 0.2);
      f.thrown++;
      if (--f.left <= 0) this.fighting = null;
    }

    for (const i of this.items) this.updateItem(i, dt, w, h);
    if (this.thief && !this.thief.update(dt, w)) this.thief = null;
    this.flying = this.flying.filter((t) => this.updateThrow(t, dt, h));
    this.bits = this.bits.filter((b) => {
      b.age += dt;
      b.vy += 900 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.age > 0.75) { b.box.remove(); return false; }
      this.put(b.box, b.x, b.y, { turn: b.spin * b.age, opacity: Math.min(1, (0.75 - b.age) * 4) });
      return true;
    });
  }

  updateItem(i, dt, w, h) {
    i.age += dt;
    const from = this.onScreen(i.spot);
    const [sx, sy] = this.seatAt(i.seat);
    // Springs: knocked about, but always comes back to its place.
    for (let k = 0; k < 3; k++) {
      const t = dt / 3;
      i.vx += (-i.x * 150 - i.vx * 7) * t;
      i.vy += (-i.y * 150 - i.vy * 7) * t;
      i.spin += (-i.turn * 130 - i.spin * 5) * t;
      i.squashing += (-i.squash * 420 - i.squashing * 9) * t;
      i.x += i.vx * t; i.y += i.vy * t; i.turn += i.spin * t; i.squash += i.squashing * t;
    }
    const calm = this.calm();
    let [x, y, scale] = [sx + i.x, sy + i.y + (calm ? 0 : 3.5 * Math.sin(this.clock * 2.1 + i.sway)), 1];
    if (!i.landed) {
      const u = Math.min(1, i.age / FLIGHT);
      // In from its own country, or from off the edge if that's round the back.
      const [fx, fy] = from ?? [sx < w / 2 ? -80 : w + 80, h * 0.2];
      x = fx + (sx - fx) * u;
      y = fy + (sy - fy) * u - 4 * 170 * u * (1 - u);
      scale = 0.4 + 0.6 * u + 1.5 * u * (1 - u);
      i.turn = (1 - u) * 5;
      if (u >= 1) { i.turn = 0; this.arrive(i); }
    }
    i.at = [x, y];
    i.box.classList.toggle('landed', i.landed);
    i.food.style.visibility = i.gone ? 'hidden' : '';
    i.box.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    const tall = Math.max(0.5, Math.min(1.6, 1 - i.squash));
    i.food.style.transform = 'rotate(' + i.turn.toFixed(3) + 'rad) scale(' + (scale / tall).toFixed(3) + ',' + (scale * tall).toFixed(3) + ')';
    i.string.hidden = !from || !i.landed;
    if (!i.string.hidden) {
      const [dx, dy] = [x - from[0], y - from[1]];
      i.string.style.height = Math.hypot(dx, dy).toFixed(1) + 'px';
      i.string.style.transform = 'translate(' + from[0].toFixed(1) + 'px,' + from[1].toFixed(1) + 'px) rotate(' + (Math.atan2(dy, dx) - Math.PI / 2).toFixed(3) + 'rad)';
    }
  }

  updateThrow(t, dt, h) {
    t.age += dt;
    const u = t.age / t.time;
    const [fx, fy] = t.from.at;
    const [tx, ty] = t.glass ?? t.to.at;
    if (u < 1) {
      // Bigger in the middle, as if it's coming up towards you and going down again.
      const scale = t.glass ? 1 + 6.5 * u * u : 1 + (t.gently ? 0.3 : 1) * 4 * u * (1 - u);
      this.put(t.box, fx + (tx - fx) * u, fy + (ty - fy) * u - 4 * t.arc * u * (1 - u), { scale, turn: t.spin * u });
      return true;
    }
    if (t.glass) return this.slide(t, tx, ty, h);
    t.box.remove();
    if (t.gently) {
      t.to.squashing += 5;
      this.sounds.chime(Math.floor(Math.random() * 8));
      this.say(t.to, banter.thanks());
      return false;
    }
    const far = Math.hypot(tx - fx, ty - fy) || 1;
    this.knock(t.to, ((tx - fx) / far) * 330, ((ty - fy) / far) * 200 - 60);
    t.to.squashing += 10;
    this.crumbs(t.to.at, t.from.treat, 5);
    this.sounds.splat();
    this.onHit(t.to.country, 0.3);
    if (!t.hush && (Math.random() < 0.4 || t.answer)) this.say(t.to, banter.retort());
    // Throw something at somebody, and they'll throw something back.
    if (t.answer) setTimeout(() => { if (this.items.includes(t.to)) this.throwFood(t.to, t.from); }, 420);
    return false;
  }

  // Splat, right in front of your nose, then a slow slide down.
  slide(t, x, y, h) {
    if (!t.hit) {
      t.hit = true;
      t.box.className = 'glass';
      this.sounds.splat();
      this.sounds.splat();
      this.crumbs([x, y], t.from.treat, 9);
    }
    const s = t.age - t.time;
    if (s > 2) { t.box.remove(); return false; }
    const slip = Math.max(0, s - 0.35);
    this.put(t.box, x, y + 95 * slip * slip + 25 * slip, {
      scale: 7.5, tall: 0.82 + 0.3 * Math.min(1, s * 3) * Math.exp(-3 * s) + 0.12 * slip, turn: t.spin, opacity: Math.min(1, (2 - s) * 2),
    });
    return true;
  }
}
