'use strict';

// WC doors (change request 2026-11-30, part B): at each CONFIG.wcs position a
// closed door drawn on the inner face of the z = 19.5 perimeter wall. It is
// not an exit and never opens the wall.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { wcDoorRect } = require(path.join(__dirname, '../js/scene.js'));
const { CONFIG } = require(path.join(__dirname, '../js/config.js'));

const EPS = 1e-9;
const near = (a, b) => Math.abs(a - b) <= EPS;

test('wcDoorRect: centred on the WC x, CONFIG.wcDoor sized, standing on the floor of the z=19.5 wall', () => {
  for (const wc of CONFIG.wcs) {
    const d = wcDoorRect(wc, CONFIG);
    assert.ok(near(d.x, wc.x));
    assert.ok(near(d.x0, wc.x - CONFIG.wcDoor.w / 2) && near(d.x1, wc.x + CONFIG.wcDoor.w / 2));
    assert.ok(near(d.w, CONFIG.wcDoor.w) && near(d.h, CONFIG.wcDoor.h));
    assert.equal(d.y0, 0);
    assert.ok(near(d.y1, CONFIG.wcDoor.h));
    assert.equal(d.z, CONFIG.hall.width, 'on the inner face of the z = 19.5 wall');
    assert.equal(d.side, 'right');
  }
});

test('wcDoorRect: about 0.9 x 2.1 m, lower than the exit openings', () => {
  assert.deepEqual(CONFIG.wcDoor, { w: 0.9, h: 2.1 });
  const d = wcDoorRect(CONFIG.wcs[0], CONFIG);
  assert.ok(d.h < 2.7, 'lower than the 2.7 m exit openings');
});

test('wcDoorRect: the door fits in the wall and never overlaps an exit opening', () => {
  for (const wc of CONFIG.wcs) {
    const d = wcDoorRect(wc, CONFIG);
    assert.ok(d.x0 >= 0 && d.x1 <= CONFIG.hall.length, 'inside the wall span');
    for (const e of CONFIG.exits.filter((x) => x.side === d.side)) {
      const overlaps = d.x1 > e.x - e.width / 2 && d.x0 < e.x + e.width / 2;
      assert.ok(!overlaps, wc.id + ' door overlaps ' + e.id);
    }
  }
});

test('the WC doors are not exits', () => {
  for (const wc of CONFIG.wcs) {
    assert.ok(!CONFIG.exits.some((e) => e.side === 'right' && Math.abs(e.x - wc.x) < e.width / 2 + CONFIG.wcDoor.w / 2), wc.id + ' listed as an exit');
  }
  assert.equal(CONFIG.exits.length, 3);
});

test('the main boards next to the WCs do not cover the doors', () => {
  for (const wc of CONFIG.wcs) {
    const d = wcDoorRect(wc, CONFIG);
    for (const b of CONFIG.mainBoards) {
      const overlaps = b.x + b.w / 2 > d.x0 && b.x - b.w / 2 < d.x1;
      assert.ok(!overlaps, b.id + ' stands in front of ' + wc.id);
    }
  }
});

test('wcDoorRect does not mutate its inputs', () => {
  const wc = Object.assign({}, CONFIG.wcs[0]);
  const before = JSON.stringify(wc);
  wcDoorRect(wc, CONFIG);
  assert.equal(JSON.stringify(wc), before);
});
