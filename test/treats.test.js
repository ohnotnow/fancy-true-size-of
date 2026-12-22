import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/treats.js';

const read = (name) => readFileSync(new URL('../data/' + name, import.meta.url), 'utf8');
const countries = JSON.parse(read('countries.json')).map((c) => c.name);
const treats = parseCsv(read('treats.csv'));
const fights = parseCsv(read('fights.csv'));

test('reads quotes, commas and doubled quotes', () => {
  assert.deepEqual(parseCsv('a,b\n"one, two","say ""cheese"""\nx,\n'), [{ a: 'one, two', b: 'say "cheese"' }, { a: 'x', b: '' }]);
});

test('nobody is left out', () => {
  const missing = countries.filter((name) => !treats.some((t) => t.country === name));
  assert.deepEqual(missing, []);
});

test('every treat belongs to a real country, and has a picture and a name', () => {
  assert.deepEqual(treats.filter((t) => !countries.includes(t.country) || !t.emoji || !t.treat), []);
});

test('every treat is either food or not', () => {
  assert.deepEqual(treats.filter((t) => !['food', 'other'].includes(t.kind)), []);
});

test('every place is a real spot on the globe', () => {
  const wrong = treats.filter((t) => t.place && !(([lat, lon, more]) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && more === undefined)(t.place.split(' ').map(Number)));
  assert.deepEqual(wrong, []);
});

test('food fights are between at least two real countries', () => {
  for (const { treat, caption, countries: sides } of fights) {
    const names = sides.split(';');
    assert.ok(names.length > 1 && caption, treat);
    assert.deepEqual(names.filter((n) => !countries.includes(n)), [], treat);
  }
});
