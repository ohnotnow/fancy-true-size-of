// Turns country outlines into 3D slabs that follow the curve of the globe.
import * as THREE from 'three';

const MAX_EDGE = 2 * Math.sin((5 * Math.PI) / 360); // 5 degrees, as a straight line

// Splits long triangle edges so big countries curve instead of cutting through the Earth.
// Whether an edge splits depends only on that edge, so neighbours always agree: no cracks.
function subdivide(points, faces) {
  const mids = new Map();
  const mid = (a, b) => {
    if (points[a].distanceTo(points[b]) <= MAX_EDGE) return -1;
    const key = a < b ? a + ',' + b : b + ',' + a;
    if (!mids.has(key)) mids.set(key, points.push(points[a].clone().add(points[b]).normalize()) - 1);
    return mids.get(key);
  };
  const out = [];
  const todo = [...faces];
  while (todo.length) {
    let [a, b, c] = todo.pop();
    let [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
    const count = (ab >= 0) + (bc >= 0) + (ca >= 0);
    if (count === 0) { out.push([a, b, c]); continue; }
    if (count === 3) { todo.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); continue; }
    // Turn the triangle until ab is long, and ca is short.
    while (ab < 0 || ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
    if (count === 1) todo.push([a, ab, c], [ab, b, c]);
    else todo.push([ab, b, bc], [a, ab, bc], [a, bc, c]);
  }
  return out;
}

function triangulate(rings) {
  const points = [];
  const loops = rings.map(({ v }) => {
    const loop = [];
    for (let i = 0; i < v.length; i += 3) loop.push(points.push(new THREE.Vector3(v[i], v[i + 1], v[i + 2])) - 1);
    return loop;
  });
  // Flatten around the polygon's own middle, so the poles and the date line are nothing special.
  const centre = loops[0].reduce((sum, i) => sum.add(points[i]), new THREE.Vector3()).normalize();
  const east = new THREE.Vector3(0, 1, 0).cross(centre);
  if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
  east.normalize();
  const north = centre.clone().cross(east);
  const flat = loops.map((loop) => loop.map((i) => {
    const [x, y] = [points[i].dot(east), points[i].dot(north)];
    const r = Math.hypot(x, y) || 1;
    const angle = points[i].angleTo(centre);
    return new THREE.Vector2((x / r) * angle, (y / r) * angle);
  }));
  const faces = THREE.ShapeUtils.triangulateShape(flat[0], flat.slice(1));
  return { points, faces: subdivide(points, faces) };
}

// Returns the slab, just its top (for shadows and dirt), its outline, its area and its middle.
export function buildCountry(polygons) {
  const points = [];
  const top = [];
  const walls = [];
  const lines = [];
  const middle = new THREE.Vector3();
  let area = 0;
  const [u, w, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  for (const rings of polygons) {
    const start = points.length;
    const poly = triangulate(rings);
    points.push(...poly.points);
    for (const [a, b, c] of poly.faces) {
      const [A, B, C] = [poly.points[a], poly.points[b], poly.points[c]];
      n.crossVectors(u.subVectors(B, A), w.subVectors(C, A));
      const size = n.length() / 2;
      area += size;
      middle.addScaledVector(A, size).addScaledVector(B, size).addScaledVector(C, size);
      if (n.dot(A) > 0) top.push(start + a, start + b, start + c);
      else top.push(start + a, start + c, start + b);
    }
    let i = start;
    for (const { seam } of rings) {
      seam.forEach((onSeam, k) => {
        if (!onSeam) lines.push(i + k, i + ((k + 1) % seam.length));
      });
      i += seam.length;
    }
  }

  const count = points.length;
  const depth = Math.min(0.03, Math.sqrt(area) * 0.15);
  const positions = new Float32Array(count * 6);
  points.forEach((p, i) => {
    p.toArray(positions, i * 3);
    p.clone().multiplyScalar(1 - depth).toArray(positions, (count + i) * 3);
  });
  for (let i = 0; i < lines.length; i += 2) {
    const [a, b] = [lines[i], lines[i + 1]];
    walls.push(a, b, count + a, b, count + b, count + a);
  }
  const position = new THREE.BufferAttribute(positions, 3);
  const normal = new THREE.BufferAttribute(positions, 3); // on a sphere, up is just outwards
  const geometry = (index) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', position);
    g.setAttribute('normal', normal);
    g.setIndex(index);
    return g;
  };
  const underside = top.map((i) => count + i);
  const slab = geometry([...top, ...walls, ...underside]);
  slab.addGroup(0, top.length, 0);
  slab.addGroup(top.length, walls.length + underside.length, 1);

  return { slab, top: geometry(top), outline: geometry(lines), area, middle: middle.normalize() };
}
