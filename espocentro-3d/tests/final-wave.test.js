'use strict';

// Final review fixes (2026-11-30): the endpoint handles of the selected wall
// are sized with the same helper as the joint nodes (jointSizePx of the
// on-screen wall length), so on a phone at fit zoom they no longer cover the
// whole wall and its body can still be dragged.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { editorCore: core } = require(path.join(__dirname, '../js/editor.js'));

test('handleSizePx: 14 px hit and 9 px drawn on long walls (desktop unchanged)', () => {
  assert.equal(typeof core.handleSizePx, 'function');
  assert.deepEqual(core.handleSizePx(200), { hit: 14, r: 9 });
  assert.deepEqual(core.handleSizePx(60), { hit: 14, r: 9 });
  assert.deepEqual(core.handleSizePx(Infinity), { hit: 14, r: 9 });
});

test('handleSizePx: capped like the joint nodes on short walls, never under 6 px', () => {
  const phonePx = 3.9 * 5.3; // a 3.9 m wall at phone fit zoom: about 20.7 px
  const h = core.handleSizePx(phonePx);
  assert.equal(h.hit, core.jointSizePx(phonePx).hit);
  assert.equal(h.hit, 6);
  assert.ok(Math.abs(h.r - 9 * 6 / 14) < 1e-9);
  // Both end handles together leave the middle of the wall free to grab.
  assert.ok(phonePx - 2 * h.hit >= 8, 'free middle ' + (phonePx - 2 * h.hit) + ' px');
  const mid = core.handleSizePx(40); // jointSizePx(40).hit = 10
  assert.equal(mid.hit, 10);
  assert.ok(Math.abs(mid.r - 9 * 10 / 14) < 1e-9);
  for (const bad of [0, -5, NaN, undefined]) assert.equal(core.handleSizePx(bad).hit, 6, String(bad));
});

test('handleSizePx: never bigger than the joint node at the same wall length', () => {
  for (const px of [5, 12, 20.7, 24, 40, 56, 57, 60, 100, 1000]) {
    assert.ok(core.handleSizePx(px).hit <= core.jointSizePx(px).hit, String(px));
  }
});
