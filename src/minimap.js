// The flat map in the corner. It only ever distorts countries as much as Mercator does:
// the jelly exaggerates how they get there, never where they end up.
import { lonOf, mercatorRing, mercatorY, RAD, wrap } from './geo.js';

const TAU = Math.PI * 2;
const TOP = mercatorY(84 * RAD);
const BOTTOM = mercatorY(-80 * RAD);
export const ASPECT = TAU / (TOP - BOTTOM);
const SEA = '#3f7f9f';
const INK = '#14213d';
const RIPPLE_SECONDS = 1.6;

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const apply = (m, [x, y, z]) => [0, 3, 6].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z);

function flatten(country, m, nearLon = 0) {
  const centre = apply(m, country.middle);
  const lon = nearLon + wrap(lonOf(centre) - nearLon);
  const poleY = centre[1] > 0 ? 6 : -6; // comfortably off the edge of the map
  return {
    lon,
    y: mercatorY(Math.asin(centre[1])),
    poleY,
    rings: country.polygons.flat().map(({ v, seam }) => ({ ...mercatorRing(v, m, lon), v, seam })),
  };
}

function toPaths({ rings, poleY, lon, y }) {
  // A ring that goes round a pole has no left or right end to close neatly, so draw it as
  // one long coastline, several laps of the world wide, and close it out of sight.
  const round = rings.some((r) => r.turns);
  const laps = round ? [-2, -1, 0, 1] : [0];
  const fill = new Path2D();
  const line = new Path2D();
  let [min, max] = [Infinity, -Infinity];
  for (const { xy, seam, turns } of rings) {
    const n = seam.length;
    for (const lap of laps) {
      const shift = lap * (turns || 1) * TAU;
      if (!turns || lap === laps[0]) fill.moveTo(xy[0] + shift, -xy[1]);
      line.moveTo(xy[0] + shift, -xy[1]);
      for (let i = 1; i <= n; i++) {
        const last = i === n;
        const x = shift + (last ? xy[0] + turns * TAU : xy[i * 2]);
        const down = last ? -xy[1] : -xy[i * 2 + 1];
        fill.lineTo(x, down);
        if (seam[i - 1]) line.moveTo(x, down);
        else line.lineTo(x, down);
        if (x < min) min = x;
        if (x > max) max = x;
      }
      if (!turns) fill.closePath();
    }
    if (turns) {
      fill.lineTo(xy[0] + 2 * turns * TAU, -poleY);
      fill.lineTo(xy[0] - 2 * turns * TAU, -poleY);
      fill.closePath();
    }
  }
  return { fill, line, rings, min, max, centre: [lon, -y], only: round ? -Math.round(lon / TAU) : null };
}

export class MiniMap {
  constructor(canvas, countries, { calm }) {
    this.canvas = canvas;
    this.countries = countries;
    this.calm = calm; // () => true when the visitor wants less motion
    this.ctx = canvas.getContext('2d');
    this.base = document.createElement('canvas').getContext('2d'); // everything standing still
    this.whole = document.createElement('canvas').getContext('2d'); // plus the jelly
    this.placed = []; // dropped countries, oldest first
    this.jelly = null;
    this.ripple = null;
    for (const c of countries) c.homePaths = toPaths(flatten(c, IDENTITY));
  }

  resize() {
    const ratio = Math.min(devicePixelRatio, 2);
    const w = Math.round(this.canvas.clientWidth * ratio);
    const h = Math.round(w / ASPECT);
    if (!w || (w === this.canvas.width && h === this.canvas.height)) return;
    for (const { canvas } of [this.ctx, this.base, this.whole]) Object.assign(canvas, { width: w, height: h });
    this.ratio = ratio;
    this.bake();
  }

  paint(ctx, paths, { fill, stroke = INK, width = 0.5, dash = [], alpha = 1 }) {
    const scale = ctx.canvas.width / TAU;
    ctx.save();
    ctx.lineWidth = (width * this.ratio) / scale;
    ctx.setLineDash(dash.map((d) => (d * this.ratio) / scale));
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    // The map repeats every 360 degrees: draw every copy that shows.
    const firstCopy = paths.only ?? Math.ceil((-Math.PI - paths.max) / TAU);
    const lastCopy = paths.only ?? Math.floor((Math.PI - paths.min) / TAU);
    for (let k = firstCopy; k <= lastCopy; k++) {
      ctx.setTransform(scale, 0, 0, scale, (k * TAU + Math.PI) * scale, TOP * scale);
      if (fill) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fill;
        ctx.fill(paths.fill, 'evenodd');
        ctx.globalAlpha = 1;
      }
      ctx.stroke(paths.line);
    }
    ctx.restore();
  }

  bake() {
    const ctx = this.base;
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    for (const c of this.countries) if (!c.moved) this.paint(ctx, c.homePaths, { fill: c.css });
    for (const c of this.countries) {
      if (c.moved) this.paint(ctx, c.homePaths, { fill: c.css, alpha: 0.25, stroke: '#fff', width: 1.5, dash: [4, 3] });
    }
    for (const c of this.placed) this.paint(ctx, c.placedPaths, { fill: c.css, width: 1.5 });
    this.dirty = true;
  }

  // Where a country's home is on the page: [x, y], then a radian east and a radian north, in pixels.
  whereIs({ homePaths: { centre: [x, y] } }) {
    const { left, top, width } = this.canvas.getBoundingClientRect();
    const scale = width / TAU;
    return [left + (x + Math.PI) * scale, top + (y + TOP) * scale, scale, 0, 0, -scale];
  }

  // `m` is how far the country has been turned from home.
  pickUp(country, m) {
    if (this.jelly) this.settle();
    this.placed = this.placed.filter((c) => c !== country);
    const target = flatten(country, m);
    this.jelly = {
      country,
      target,
      held: true,
      rings: target.rings.map((r) => ({ ...r, xy: r.xy.slice(), speed: new Float64Array(r.xy.length) })),
    };
    this.bake();
  }

  move(m) {
    this.jelly.target = flatten(this.jelly.country, m, this.jelly.target.lon);
  }

  plop(power) {
    const { jelly } = this;
    jelly.held = false;
    if (this.calm()) return;
    this.ripple = { y: jelly.target.y, t: 0, size: 0.008 + 0.055 * power };
    for (const { xy, speed } of jelly.rings) {
      for (let i = 0; i < xy.length; i += 2) {
        speed[i] += (xy[i] - jelly.target.lon) * (4 + 5 * power);
        speed[i + 1] -= (xy[i + 1] - jelly.target.y) * (4 + 5 * power);
      }
    }
  }

  // Every point of the outline is on its own spring. The springs differ smoothly around
  // the shape, which is what makes it wobble rather than just bounce.
  setSprings() {
    const { target, rings } = this.jelly;
    rings.forEach((ring, r) => {
      const { xy } = target.rings[r];
      ring.springs ??= new Float64Array(xy.length / 2);
      for (let i = 0; i < xy.length; i += 2) {
        const angle = Math.atan2(xy[i + 1] - target.y, xy[i] - target.lon);
        ring.springs[i / 2] = 170 * (1 + 0.45 * Math.sin(3 * angle));
      }
    });
  }

  wobble(dt) {
    const { target, rings } = this.jelly;
    let busy = 0;
    rings.forEach((ring, r) => {
      const goal = target.rings[r];
      ring.turns = goal.turns;
      const { xy, speed, springs } = ring;
      if (this.calm()) { xy.set(goal.xy); return; }
      for (let i = 0; i < xy.length; i += 2) {
        const stiffness = springs[i / 2];
        for (let k = i; k < i + 2; k++) {
          const gap = goal.xy[k] - xy[k];
          speed[k] += (gap * stiffness - speed[k] * 5) * dt;
          xy[k] += speed[k] * dt;
          busy = Math.max(busy, Math.abs(gap), Math.abs(speed[k]) * 0.1);
        }
      }
    });
    return busy;
  }

  settle() {
    const { country, target } = this.jelly;
    country.placedPaths = toPaths(target);
    this.placed.push(country);
    this.jelly = null;
    this.bake();
  }

  update(dt) {
    if (this.jelly) {
      let busy = 0;
      this.setSprings();
      const steps = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < steps; i++) busy = this.wobble(dt / steps);
      if (!this.jelly.held && busy < 0.002) this.settle();
      this.dirty = true;
    }
    if (this.ripple && (this.ripple.t += dt) > RIPPLE_SECONDS) this.ripple = null;
    if (this.ripple || this.dirty) this.draw();
    this.dirty = Boolean(this.ripple);
  }

  draw() {
    const { ctx, whole } = this;
    const { width: w, height: h } = this.canvas;
    whole.drawImage(this.base.canvas, 0, 0);
    if (this.jelly) {
      const { country, rings, target } = this.jelly;
      this.paint(whole, toPaths({ ...target, rings }), { fill: country.css, stroke: '#ff4d94', width: 3 });
    }
    if (!this.ripple) { ctx.drawImage(whole.canvas, 0, 0); return; }

    // A proper dist-scroller: slide each scanline sideways by a sine wave.
    const { y, t, size: strength } = this.ripple;
    const from = ((TOP - y) / (TOP - BOTTOM)) * h;
    for (let row = 0; row < h; row++) {
      const away = Math.abs(row - from) / h;
      const arrived = Math.max(0, Math.min(1, (t * 1.8 - away) * 8));
      const size = w * strength * arrived * Math.exp(-3 * t - 1.5 * away);
      const x = Math.round(size * Math.sin(28 * away - 24 * t));
      ctx.drawImage(whole.canvas, 0, row, w, 1, x, row, w, 1);
      if (x) ctx.drawImage(whole.canvas, 0, row, w, 1, x > 0 ? x - w : x + w, row, w, 1);
    }
  }
}
