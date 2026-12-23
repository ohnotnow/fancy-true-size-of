// A worm that pops up next to the food, has a look round, grabs it and legs it.
const SVG = 'http://www.w3.org/2000/svg';
const RISE = 0.8; // seconds
const LOOK = 1.6; // when it stops looking about and goes for it
const GRAB = 1.95;
const LENGTH = 230;

const ease = (t) => 1 - (1 - t) ** 3;
const clamp = (n) => Math.max(0, Math.min(1, n));

export class Thief {
  // `size` is 1 on a big screen. `loot` is a picture of the food, and `onGrab` is for when it gets hold of the food.
  constructor({ layer, item, loot, way, size, onGrab }) {
    Object.assign(this, { item, way, size, onGrab, age: 0, trail: null });
    this.box = document.createElementNS(SVG, 'svg');
    const part = (kind, looks) => {
      const node = document.createElementNS(SVG, kind);
      for (const [name, value] of Object.entries(looks)) node.setAttribute(name, value);
      this.box.append(node);
      return node;
    };
    const line = { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    this.hole = part('ellipse', { rx: 38 * size, ry: 15 * size, fill: '#3b2212', stroke: '#6d4526', 'stroke-width': 6 * size });
    this.body = [
      part('path', { ...line, stroke: '#8f2f4c', 'stroke-width': 34 * size }),
      part('path', { ...line, stroke: '#f0819b', 'stroke-width': 28 * size }),
      part('path', { ...line, stroke: '#d9607e', 'stroke-width': 28 * size, 'stroke-linecap': 'butt', 'stroke-dasharray': [5 * size, 15 * size].join(' ') }),
    ];
    this.eyes = [-1, 1].map((side) => ({
      side,
      white: part('circle', { r: 9 * size, fill: '#fff', stroke: '#1d1204', 'stroke-width': 1.5 * size }),
      pupil: part('circle', { r: 4.2 * size, fill: '#1d1204' }),
    }));
    this.loot = document.createElement('span');
    this.loot.append(loot);
    this.loot.hidden = true;
    layer.append(this.box, this.loot);
    this.from = [item.at[0] - way * 95 * size, item.at[1] + 30 * size];
  }

  // Gives back false once it has got clean away.
  update(dt, width) {
    this.age += dt;
    const { age, size, way, from: [hx, hy], item } = this;
    const [ix, iy] = item.at;
    const running = age - GRAB;
    let head;
    if (running < 0) {
      const up = [hx + 13 * size * Math.sin(age * 6), hy - 105 * size * ease(clamp(age / RISE))];
      const lunge = clamp((age - LOOK) / (GRAB - LOOK)) ** 2;
      head = [up[0] + (ix - up[0]) * lunge, up[1] + (iy - up[1]) * lunge];
    } else {
      if (!this.trail) {
        this.trail = this.neck([ix, iy]);
        this.start = [ix, iy];
        this.loot.hidden = false;
        this.onGrab();
      }
      const [sx, sy] = this.start;
      head = [sx + way * size * (200 * running + 380 * running ** 2), sy - 26 * size * Math.sin(running * 15) * clamp(running * 3)];
      this.trail.push(head);
    }
    this.draw(running < 0 ? this.neck(head) : this.tail(), head, running < 0 ? [ix, iy] : [head[0] + way * 100, head[1]]);
    const gone = running > 0 && Math.abs(head[0] - width / 2) > width / 2 + (LENGTH + 80) * size;
    if (gone) this.remove();
    return !gone;
  }

  remove() {
    this.box.remove();
    this.loot.remove();
  }

  // While it's still in its hole: straight up, then bending over towards whatever it's after.
  neck([x, y]) {
    const hx = this.from[0];
    const hy = this.from[1] - 10 * this.size; // tucked in behind the front of the hole
    const bend = Math.min(hy, y) - 50 * this.size * clamp(this.age / RISE);
    return Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      return [hx * (1 - t) ** 2 + 2 * hx * t * (1 - t) + x * t * t, hy * (1 - t) ** 2 + 2 * bend * t * (1 - t) + y * t * t];
    });
  }

  // Once it's off, it follows its own nose.
  tail() {
    let left = LENGTH * this.size;
    let i = this.trail.length - 1;
    while (i > 0 && left > 0) {
      left -= Math.hypot(this.trail[i][0] - this.trail[i - 1][0], this.trail[i][1] - this.trail[i - 1][1]);
      i--;
    }
    this.out = left <= 0; // right out of the hole
    this.trail = this.trail.slice(i);
    return this.trail;
  }

  draw(points, [x, y], [tx, ty]) {
    const { size } = this;
    const d = 'M' + points.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L');
    for (const path of this.body) path.setAttribute('d', d);
    this.hole.setAttribute('cx', this.from[0]);
    this.hole.setAttribute('cy', this.from[1]);
    this.hole.style.opacity = this.out ? 0 : clamp(this.age * 6);
    const far = Math.hypot(tx - x, ty - y) || 1;
    for (const { side, white, pupil } of this.eyes) {
      const [ex, ey] = [x + side * 9 * size, y - 10 * size];
      const look = 4 * size * Math.min(1, far / 20);
      white.setAttribute('cx', ex);
      white.setAttribute('cy', ey);
      pupil.setAttribute('cx', ex + ((tx - x) / far) * look);
      pupil.setAttribute('cy', ey + ((ty - y) / far) * look);
    }
    this.loot.style.transform = 'translate(' + (x + this.way * 52 * size).toFixed(1) + 'px,' + (y + 4 * size).toFixed(1) + 'px) translate(-50%,-50%) rotate(' + (0.25 * Math.sin(this.age * 22)).toFixed(3) + 'rad)';
  }
}
