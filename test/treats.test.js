import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as banter from '../src/banter.js';
import { parseCsv } from '../src/csv.js';
import { readMore } from '../src/party.js';

const read = (name) => readFileSync(new URL('../data/' + name, import.meta.url), 'utf8');
const countries = JSON.parse(read('countries.json')).map((c) => c.name);
const treats = parseCsv(read('treats.csv'));
const fights = parseCsv(read('fights.csv'));
const truces = parseCsv(read('truces.csv'));
const looks = parseCsv(read('looks.csv'));

test('reads quotes, commas and doubled quotes', () => {
  assert.deepEqual(parseCsv('a,b\n"one, two","say ""cheese"""\nx,\n'), [{ a: 'one, two', b: 'say "cheese"' }, { a: 'x', b: '' }]);
});

test('only offers Wikipedia when there is a page', () => {
  assert.equal(readMore({ treat: 'Claclo', wikipedia: '' }), null);
  assert.equal(readMore({ treat: 'Sheer yakh', wikipedia: 'Afghan cuisine' }), 'https://en.wikipedia.org/wiki/Afghan_cuisine');
});

test('we know what every treat looks like, and each one has its own picture', () => {
  const name = ({ country, treat }) => country + ': ' + treat;
  assert.deepEqual(looks.map(name).sort(), treats.map(name).sort());
  assert.deepEqual(looks.filter((l) => !l.look), []);
  assert.equal(new Set(looks.map((l) => l.picture)).size, looks.length);
  assert.deepEqual(looks.filter((l) => !/^[a-z0-9-]+$/.test(l.picture)), []);
  assert.deepEqual(looks.filter((l) => !existsSync(new URL('../pictures/' + l.picture + '.webp', import.meta.url))), []);
});

test('every treat can say what it is', () => {
  assert.deepEqual(treats.filter((t) => !t.what), []);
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

test('everyone in a famous food fight has something of theirs to throw', () => {
  for (const { treat, countries: sides } of fights) {
    const empty = sides.split(';').filter((n) => !treats.some((t) => t.country === n && t.mood === 'fight' && t.kind === 'food'));
    assert.deepEqual(empty, [], treat);
  }
});

test('truces are between real countries, listed once, and nobody in one has a food fight', () => {
  const key = (a, b) => [a, b].sort().join('|');
  const pairs = truces.map((t) => key(t.one, t.other));
  assert.deepEqual(truces.filter((t) => !countries.includes(t.one) || !countries.includes(t.other) || !['quiet', 'share'].includes(t.how)), []);
  assert.deepEqual(pairs.filter((p, i) => pairs.indexOf(p) !== i), []);
  for (const { treat, countries: sides } of fights) {
    const names = sides.split(';');
    for (const a of names) for (const b of names) assert.ok(!pairs.includes(key(a, b)), treat + ': ' + a + ' and ' + b);
  }
});

test('knows a doughnut when it sees one', () => {
  assert.equal(banter.kindOf({ emoji: '🍩' }), 'a doughnut');
  assert.equal(banter.kindOf({ emoji: '🌶️' }), 'spicy');
  assert.equal(banter.kindOf({ emoji: '🐧' }), null);
});
