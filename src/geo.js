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
  return { v: Float64Array.from(v), seam };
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
