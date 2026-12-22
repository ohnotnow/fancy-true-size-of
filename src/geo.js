// Sphere and Mercator maths. No drawing in here.
// Points on the globe are unit vectors: y is north, longitude 0 is +x.

export const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const MAX_LAT = 89.5 * RAD; // Mercator runs off to infinity at the poles
const STEP = 1.5; // degrees between points along a border

export const wrap = (a, turn = TAU) => a - turn * Math.round(a / turn);
export const mercatorY = (lat) => Math.asinh(Math.tan(Math.max(-MAX_LAT, Math.min(MAX_LAT, lat))));
export const lonOf = ([x, , z]) => Math.atan2(-z, x);

export function toVec(lon, lat) {
  const c = Math.cos(lat * RAD);
  return [c * Math.cos(lon * RAD), Math.sin(lat * RAD), -c * Math.sin(lon * RAD)];
}

// Turns a GeoJSON ring into vectors, adding points along long straight borders so
// that they follow the curve of the Earth. `seam[i]` marks a segment (i to i+1) that
// only exists because the source data is cut at the 180 degree line.
export function prepareRing(coords) {
  const pts = coords.slice(0, -1).filter(([, lat]) => Math.abs(lat) < 89.9);
  const v = [];
  const seam = [];
  pts.forEach(([lon, lat], i) => {
    const [lon2, lat2] = pts[(i + 1) % pts.length];
    const dLon = wrap(lon2 - lon, 360);
    const dLat = lat2 - lat;
    const length = Math.hypot(dLon * Math.cos(((lat + lat2) / 2) * RAD), dLat);
    if (length < 1e-6) return;
    const n = Math.ceil(length / STEP);
    const onSeam = Math.abs(lon) > 179.99 && Math.abs(lon2) > 179.99;
    for (let k = 0; k < n; k++) {
      v.push(...toVec(lon + (dLon * k) / n, lat + (dLat * k) / n));
      seam.push(onSeam);
    }
  });
  return { v: Float64Array.from(v), seam, ...surround(v) };
}

// The middle of a ring, and the cosine of the angle to its furthest point.
function surround(v) {
  const sum = [0, 0, 0];
  v.forEach((n, i) => { sum[i % 3] += n; });
  const length = Math.hypot(...sum) || 1;
  const middle = sum.map((n) => n / length);
  let reach = 1;
  for (let i = 0; i < v.length; i += 3) {
    reach = Math.min(reach, middle[0] * v[i] + middle[1] * v[i + 1] + middle[2] * v[i + 2]);
  }
  return { middle, reach };
}

// Stand at `p` and turn to follow the ring all the way round. If you end up having
// turned full circle, you're inside it. Works anywhere, poles included.
function goesRound({ v, middle, reach }, [px, py, pz]) {
  if (middle[0] * px + middle[1] * py + middle[2] * pz < reach) return false;
  const across = Math.abs(py) < 0.9 ? [pz, 0, -px] : [0, -pz, py];
  const size = Math.hypot(...across);
  const [ax, ay, az] = across.map((n) => n / size);
  const [bx, by, bz] = [py * az - pz * ay, pz * ax - px * az, px * ay - py * ax];
  const bearing = (i) => Math.atan2(v[i] * bx + v[i + 1] * by + v[i + 2] * bz, v[i] * ax + v[i + 1] * ay + v[i + 2] * az);
  let turned = 0;
  let last = bearing(v.length - 3);
  for (let i = 0; i < v.length; i += 3) {
    const next = bearing(i);
    turned += wrap(next - last);
    last = next;
  }
  return Math.abs(turned) > Math.PI;
}

// Is this spot part of the country? The first ring is the coast, any others are holes.
export const covers = (polygons, p) =>
  polygons.some(([coast, ...holes]) => goesRound(coast, p) && !holes.some((hole) => goesRound(hole, p)));

// How many times too big a country looks on a Mercator map, compared with the equator.
export function mapStretch(polygons, area) {
  let total = 0;
  for (const rings of polygons) {
    rings.forEach(({ v }, r) => {
      const { xy, turns } = mercatorRing(v, [1, 0, 0, 0, 1, 0, 0, 0, 1], lonOf(v));
      if (turns) total = Infinity;
      let sum = 0;
      for (let i = 0; i < xy.length; i += 2) {
        const j = (i + 2) % xy.length;
        sum += xy[i] * xy[j + 1] - xy[j] * xy[i + 1];
      }
      total += (Math.abs(sum) / 2) * (r ? -1 : 1);
    });
  }
  return total / area;
}

// Rotates a ring by `m` (3x3, row by row) and flattens it to Mercator x,y in radians.
// x carries on past 180 degrees rather than jumping, so outlines never tear.
// `turns` is +1 or -1 when the ring goes all the way round a pole, otherwise 0.
export function mercatorRing(v, m, centreLon) {
  const xy = new Float64Array((v.length / 3) * 2);
  let first = 0;
  let prev = centreLon;
  for (let i = 0, j = 0; i < v.length; i += 3, j += 2) {
    const x = m[0] * v[i] + m[1] * v[i + 1] + m[2] * v[i + 2];
    const y = m[3] * v[i] + m[4] * v[i + 1] + m[5] * v[i + 2];
    const z = m[6] * v[i] + m[7] * v[i + 1] + m[8] * v[i + 2];
    prev += wrap(Math.atan2(-z, x) - prev);
    if (i === 0) first = prev;
    xy[j] = prev;
    xy[j + 1] = mercatorY(Math.asin(Math.max(-1, Math.min(1, y))));
  }
  const end = prev + wrap(first - prev);
  return { xy, turns: Math.round((end - first) / TAU) };
}
