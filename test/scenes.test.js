import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choose, possible, SCENES } from '../src/scenes.js';

const everyone = ['guest', 'host'];
const all = possible({ edible: everyone, everyone, rivals: true, calm: false });

test('every scene can turn up when there are rivals with food', () => {
  assert.deepEqual([...all].sort(), Object.keys(SCENES).sort());
});

test('nobody throws anything, or thinks about it, when there is a truce', () => {
  assert.deepEqual(possible({ edible: everyone, everyone, rivals: false, truce: true, calm: false }), ['thief', 'swap']);
  assert.deepEqual(possible({ edible: everyone, everyone, rivals: false, truce: true, calm: true }), ['swap']);
});

test('something still happens when there is only one thing it could be', () => {
  assert.equal(choose(['swap'], { last: 'swap' }), 'swap');
});

test('nothing gets thrown, ambushed or pinched when you want less motion', () => {
  assert.deepEqual(possible({ edible: everyone, everyone, rivals: true, calm: true }), ['scoff', 'swap']);
});

test('nothing needs food when nobody brought any', () => {
  assert.deepEqual(possible({ edible: [], everyone, rivals: false, calm: false }), ['swap']);
  assert.equal(choose(possible({ edible: ['guest'], everyone: ['guest'], rivals: false, calm: false })), null);
});

test('about one in three is a fight, and nothing happens twice running', () => {
  const seen = {};
  let last = null;
  for (let i = 0; i < 20000; i++) {
    const scene = choose(all, { last });
    assert.notEqual(scene, last);
    seen[scene] = (seen[scene] ?? 0) + 1;
    last = scene;
  }
  assert.ok(Math.abs(seen.fight / 20000 - 1 / 3) < 0.02, 'fights: ' + seen.fight);
  for (const scene of all) assert.ok(seen[scene] > 1500, scene + ': ' + seen[scene]);
});

test('famous rivals always kick off', () => {
  for (let i = 0; i < 100; i++) assert.equal(choose(all, { famous: true, last: 'fight' }), 'fight');
});
