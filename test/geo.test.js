import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { mercatorRing, prepareRing, RAD } from '../src/geo.js';
import { buildCountry } from '../src/mesh.js';

const countries = JSON.parse(readFileSync(new URL('../data/countries.json', import.meta.url), 'utf8'));
const prepared = (name) => countries.find((c) => c.name === name).polygons.map((rings) => rings.map(prepareRing));
const STILL = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// Moves something south along its own meridian.
function slideSouth(lon, degrees) {
  const west = new Vector3(-Math.sin(lon * RAD), 0, -Math.cos(lon * RAD)).negate();
  const e = new Matrix4().makeRotationAxis(west, -degrees * RAD).elements;
  return [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
}

const mapArea = (rings, m) => Math.abs(rings.reduce((total, [outer]) => {
  const { xy } = mercatorRing(outer.v, m, 0);
  let sum = 0;
  for (let i = 0; i < xy.length; i += 2) {
    const j = (i + 2) % xy.length;
    sum += xy[i] * xy[j + 1] - xy[j] * xy[i + 1];
  }
  return total + sum / 2;
}, 0));

// Real areas in millions of square km. Antarctica is without its floating ice shelves,
// because the border data leaves them out.
for (const [name, real] of [['Greenland', 2.166], ['Brazil', 8.51], ['Russia', 17.1], ['Antarctica', 12.3]]) {
  test(name + ' is the right size on the globe', () => {
    const area = buildCountry(prepared(name)).area * 6.371 ** 2;
    assert.ok(Math.abs(area / real - 1) < 0.05, name + ' came out as ' + area.toFixed(2));
  });
}

test('a small square at 60 degrees north looks four times too big on the flat map', () => {
  const square = [[[[0, 59.9], [0.4, 59.9], [0.4, 60.1], [0, 60.1], [0, 59.9]]]].map((r) => r.map(prepareRing));
  const ratio = mapArea(square, STILL) / buildCountry(square).area;
  assert.ok(Math.abs(ratio - 4) < 0.05, 'ratio was ' + ratio);
});

test('Greenland shrinks on the flat map to its true size at the equator', () => {
  const greenland = prepared('Greenland');
  const { area } = buildCountry(greenland);
  assert.ok(mapArea(greenland, STILL) / area > 8);
  const moved = mapArea(greenland, slideSouth(-40, 73)) / area;
  assert.ok(moved > 1 && moved < 1.1, 'ratio was ' + moved);
});

test('only Antarctica goes round a pole', () => {
  const round = countries.filter(({ polygons }) =>
    polygons.flat().some((ring) => mercatorRing(prepareRing(ring).v, STILL, 0).turns));
  assert.deepEqual(round.map((c) => c.name), ['Antarctica']);
});
