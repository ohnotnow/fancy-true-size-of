import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, flatMap, plainly, splash, title } from '../src/facts.js';

const place = (name, area, people) => ({ name, area, people });
const uk = place('United Kingdom', 244, 66.8e6);
const australia = place('Australia', 7690, 25.4e6);

for (const [one, other, expected] of [
  [uk, australia, 'The United Kingdom would fit inside Australia 32 times, but has 2.6 times the people!'],
  [australia, uk, 'Australia is 32 times the size of the United Kingdom, but has only a third of the people!'],
  [place('Czechia', 79, 10.7e6), place('Botswana', 582, 2.3e6), 'Czechia is a seventh the size of Botswana, but has 4.7 times the people!'],
  [place('The Gambia', 100, 100), place('Fiji', 98, 95), 'The Gambia is about the same size as Fiji, and has about as many people.'],
  [place('Falkland Islands', 12, 3398), uk, 'The Falkland Islands would fit inside the United Kingdom 20 times, and have one person for every 20,000 there.'],
  [place('Ashmore and Cartier Islands', 1, 0), uk, 'The Ashmore and Cartier Islands would fit inside the United Kingdom 240 times, and nobody lives there at all!'],
]) {
  test(one.name + ' on ' + other.name, () => assert.equal(compare(one, other), expected));
}

test('a splash says how much flat maps exaggerate', () => {
  assert.equal(splash(uk, 2.7), 'Splash! Flat maps make the United Kingdom look 2.7 times too big.');
  assert.match(splash(place('Kenya'), 1.0), /about right/);
  assert.match(splash(place('Antarctica'), Infinity), /chop the bottom off/);
});

test('says what kind of visit it is', () => {
  const falklands = place('Falkland Islands');
  assert.equal(title(uk, { host: australia }), 'The United Kingdom drops in on Australia');
  assert.equal(title(falklands, { host: uk }), 'The Falkland Islands drop in on the United Kingdom');
  assert.equal(title(uk, { hole: uk, home: true }), 'The United Kingdom comes home');
  assert.equal(title(uk, { hole: australia }), 'The United Kingdom finds a hole to sit in');
  assert.equal(title(falklands, {}), 'The Falkland Islands go for a paddle');
});

test('the flat map tells a fib, and then you get the truth', () => {
  const mali = place('Mali', 1240, 19.7e6);
  const greenland = place('Greenland', 2166, 56e3);
  const falklands = place('Falkland Islands', 12, 3398);
  assert.deepEqual(flatMap(uk, mali, 2.66), {
    claim: 'The flat map says the United Kingdom is half the size of Mali.', truth: "It's really a fifth!",
  });
  assert.deepEqual(flatMap(mali, greenland, 1 / 15), {
    claim: 'The flat map says Mali would fit inside Greenland 26 times.', truth: "It's really half the size!",
  });
  assert.deepEqual(flatMap(falklands, mali, 2.5), {
    claim: 'The flat map says the Falkland Islands would fit inside Mali 41 times.', truth: 'They would really fit inside 100 times!',
  });
  assert.deepEqual(flatMap(uk, undefined, 2.9), { claim: 'The flat map says the United Kingdom is this big.', truth: "That's 2.9 times too big!" });
});

test('admits it when the flat map is about right, or has no answer at all', () => {
  const kenya = place('Kenya', 580, 52e6);
  const uganda = place('Uganda', 241, 44e6);
  assert.equal(flatMap(kenya, uganda, 1.01).fair, true);
  assert.equal(flatMap(kenya, undefined, 1.01), null);
  for (const stretch of [Infinity, 0, NaN]) assert.equal(flatMap(kenya, uganda, stretch), null); // Antarctica
});

test('says nothing but the size when two countries are at war', () => {
  assert.equal(plainly(uk, australia), 'Australia is 32 times the size of the United Kingdom.');
  assert.equal(plainly(australia, uk), 'Australia is 32 times the size of the United Kingdom.');
  assert.equal(plainly(place('Here', 100), place('There', 99)), 'Here and There are about the same size.');
  assert.equal(title(uk, { host: australia, quiet: true }), 'The United Kingdom next to Australia, to scale');
});
