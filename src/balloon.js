// The flat map's version of a country: it peels off the map in the corner at the size the map
// claims it is, and hangs over the real one until the brass tack gets it. Then it slowly sags (or
// puffs up, if the map made it too small) until it's exactly the shape and size of the real one.

const FLOAT_SECONDS = 1; // from the map to the globe
export const SAG_SECONDS = 2;
const FADE_SECONDS = 0.35; // once it matches, it melts into the real one
const BEATS = [0, 0.18, 0.36, 0.54, 1]; // it goes in four lurches, one for each note: wah, wah, wah, waaah
const EDGE = '#ff4d94'; // raspberry, like the outline of the real one

const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

// How far it has got, from 0 to 1: always moving, with a bit of a lurch on every beat.
function lurch(t) {
  if (t >= 1) return 1;
  const i = BEATS.findLastIndex((beat) => beat <= t);
  const [from, to] = [BEATS[i], BEATS[i + 1]];
  const along = (t - from) / (to - from);
  return from + (to - from) * (0.4 * along + 0.6 * (1 - (1 - along) ** 3));
}

export class Balloon {
  // `onSag` and `onPuff` make the noise, and give back a way to hush it.
  constructor({ canvas, whereOnMap, calm, onSag, onPuff }) {
    Object.assign(this, { canvas, whereOnMap, calm, onSag, onPuff });
    this.ctx = canvas.getContext('2d');
    this.now = null;
  }

  // The stretches are how many times too big the flat map makes each of them, by area.
  // Without a host it's compared with the equator, where the map tells the truth: a stretch of 1.
  start({ guest, guestStretch, hostStretch }) {
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = this.canvas.clientWidth * ratio;
    this.canvas.height = this.canvas.clientHeight * ratio;
    this.ratio = ratio;
    this.now = {
      guest,
      claimed: 1 / Math.sqrt(hostStretch), // the size the map says it is, next to the host
      honest: 1 / Math.sqrt(guestStretch), // its true size
      reach: Math.sqrt((guest.area * guestStretch) / Math.PI), // roughly how wide it is on the map
      home: this.whereOnMap(guest),
      age: 0,
      popped: null, // seconds since the tack went in
    };
  }

  // `delay` is how long the tack takes to get there.
  pop(delay) {
    if (!this.now) return;
    if (this.calm()) this.clear();
    else this.now.popped = -delay;
  }

  // Skip to the end.
  finish() {
    if (!this.now) return;
    this.hush?.();
    this.hush = null;
    this.now.popped = Math.max(this.now.popped, SAG_SECONDS);
  }

  clear() {
    this.hush?.();
    this.hush = null;
    this.now = null;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // `spot` is where the real one is on screen: [x, y], then how far a radian east and a radian
  // north take you, both in pixels. That way it leans and turns with the country underneath.
  // `matrix` takes any point of the real one to the screen.
  update(dt, spot, matrix) {
    const { now } = this;
    if (!now || !spot) return;
    now.age += dt;
    const before = now.popped;
    if (before !== null) now.popped += dt;
    if (before < 0 && now.popped >= 0) this.hush = (now.claimed > now.honest ? this.onSag : this.onPuff)(SAG_SECONDS, BEATS);
    if (now.popped > SAG_SECONDS + FADE_SECONDS) { this.clear(); return; }

    const t = this.calm() ? 1 : smooth(Math.min(1, now.age / FLOAT_SECONDS));
    const lift = this.calm() ? 0 : 14 + 5 * Math.sin(now.age * 3.1);
    const [x, y, ...axes] = spot;
    const place = mix(now.home, [x, y - lift, ...axes.map((n) => n * now.claimed)], t);
    place[1] -= Math.sin(t * Math.PI) * 60;

    const { ctx, ratio, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const sagged = lurch(Math.max(0, now.popped ?? 0) / SAG_SECONDS);
    this.paint(place, spot, matrix, sagged, clamp((SAG_SECONDS + FADE_SECONDS - now.popped) / FADE_SECONDS, 0, 1));
  }

  // Its outline on screen: the flat map's shape at `place`, or the real shape, or part way between.
  outline([x, y, ex, ey, nx, ny], matrix, sagged) {
    const { guest, age } = this.now;
    const { centre: [cx, down], rings } = guest.homePaths;
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    const m = matrix.elements;
    // It wrinkles on the way, but never at either end.
    const wrinkle = 0.16 * sagged * (1 - sagged);
    const fill = new Path2D();
    const line = new Path2D();
    rings.forEach(({ xy, v, seam }) => {
      for (let i = 0; i <= seam.length; i++) {
        const k = i % seam.length;
        const [east, north] = [xy[k * 2] - cx, xy[k * 2 + 1] + down];
        let px = x + east * ex + north * nx;
        let py = y + east * ey + north * ny;
        if (sagged) {
          const [a, b, c] = [v[k * 3], v[k * 3 + 1], v[k * 3 + 2]];
          const depth = m[3] * a + m[7] * b + m[11] * c + m[15];
          const realX = ((m[0] * a + m[4] * b + m[8] * c + m[12]) / depth + 1) / 2 * w;
          const realY = (1 - (m[1] * a + m[5] * b + m[9] * c + m[13]) / depth) / 2 * h;
          px += (realX - px) * sagged;
          py += (realY - py) * sagged;
          const angle = Math.atan2(north, east);
          const crumple = wrinkle * (Math.sin(5 * angle + 7 * age) + 0.6 * Math.sin(12 * angle - 11 * age));
          px += (px - x) * crumple;
          py += (py - y) * crumple;
        }
        if (i) fill.lineTo(px, py);
        else fill.moveTo(px, py);
        // The data is cut at the 180 degree line. That's not a real border.
        if (i && !seam[i - 1]) line.lineTo(px, py);
        else line.moveTo(px, py);
      }
      fill.closePath();
    });
    return { fill, line };
  }

  paint(place, spot, matrix, sagged, alpha) {
    const { ctx, ratio, now } = this;
    const { fill, line } = this.outline(place, matrix, sagged);
    const pixels = ([, , ex, ey, nx, ny]) => Math.sqrt(Math.abs(ex * ny - ey * nx)); // to a radian
    const r = now.reach * (pixels(place) * (1 - sagged) + pixels(spot) * now.honest * sagged);
    const [x, y] = mix(place.slice(0, 2), spot.slice(0, 2), sagged);
    const shine = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, 0, x, y, r * 1.7);
    shine.addColorStop(0, '#fff');
    shine.addColorStop(0.22, now.guest.css);
    shine.addColorStop(0.65, now.guest.css);
    shine.addColorStop(1, '#6b4a3a');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = shine;
    ctx.shadowColor = 'rgb(0 0 0 / 0.6)';
    ctx.shadowBlur = 18 * ratio * (1 - sagged);
    ctx.shadowOffsetY = 12 * ratio * (1 - sagged);
    ctx.fill(fill, 'evenodd');
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = EDGE;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.stroke(line);
    ctx.restore();
  }
}
