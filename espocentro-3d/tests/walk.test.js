'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { moveWithCollision, fixedObstacles } = require(path.join(__dirname, '../js/walk.js'));
const { distPointToSegment } = require(path.join(__dirname, '../js/geometry.js'));
const { CONFIG } = require(path.join(__dirname, '../js/config.js'));
const HALL = CONFIG.hall;

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const wall = (x1, z1, x2, z2, id = 'w') => ({ id, standId: 's1', x1, z1, x2, z2 });
const dist = (p, w) => distPointToSegment(p, { x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 });
const finite = (p) => Number.isFinite(p.x) && Number.isFinite(p.z);

// A vertical wall at x = 10 from z = 5 to z = 15.
const WALL_X10 = wall(10, 5, 10, 15);

// ---- required by the brief (Step 1) ---------------------------------------

test('moving 1 m into a wall from 0.5 m away stops at distance >= 0.3', () => {
  const p = moveWithCollision({ x: 9.5, z: 10 }, { x: 1, z: 0 }, [WALL_X10], HALL);
  assert.ok(dist(p, WALL_X10) >= 0.3, 'distance ' + dist(p, WALL_X10));
  assert.ok(p.x < 10, 'stays on the near side, x=' + p.x);
  assert.ok(near(p.z, 10, 1e-6), 'no sideways drift, z=' + p.z);
  assert.ok(p.x > 9.6, 'still moves up to the wall, x=' + p.x);
});

test('moving diagonally along a wall keeps the parallel component', () => {
  const p = moveWithCollision({ x: 9.5, z: 8 }, { x: 1, z: 1 }, [WALL_X10], HALL);
  assert.ok(dist(p, WALL_X10) >= 0.3);
  assert.ok(p.x < 10);
  assert.ok(near(p.z, 9, 1e-6), 'parallel component kept, z=' + p.z);
  assert.ok(near(p.x, 9.7, 1e-6), 'slides flush with the wall, x=' + p.x);
});

test('moving past x = 70 is clamped to 70 - 0.3', () => {
  const p = moveWithCollision({ x: 69, z: 10 }, { x: 5, z: 0 }, [], HALL);
  assert.ok(near(p.x, HALL.length - 0.3), 'x=' + p.x);
  assert.equal(p.z, 10);
});

// ---- edge cases ------------------------------------------------------------

test('zero delta returns the same position', () => {
  const p = moveWithCollision({ x: 20, z: 3 }, { x: 0, z: 0 }, [WALL_X10], HALL);
  assert.deepEqual(p, { x: 20, z: 3 });
});

test('a large delta does not tunnel through a thin wall', () => {
  const p = moveWithCollision({ x: 5, z: 10 }, { x: 30, z: 0 }, [WALL_X10], HALL);
  assert.ok(p.x < 10 && dist(p, WALL_X10) >= 0.3, 'x=' + p.x);
  const q = moveWithCollision({ x: 5, z: 10 }, { x: 1e6, z: 3 }, [WALL_X10], HALL);
  assert.ok(finite(q) && q.x < 10, 'huge delta x=' + q.x);
});

test('a position already inside the radius does not teleport or NaN', () => {
  const start = { x: 9.9, z: 10 }; // 0.1 m from the wall
  const still = moveWithCollision(start, { x: 0, z: 0 }, [WALL_X10], HALL);
  assert.deepEqual(still, start);
  const closer = moveWithCollision(start, { x: 0.05, z: 0 }, [WALL_X10], HALL);
  assert.ok(finite(closer) && closer.x <= 9.9 + 1e-9 && closer.x > 9.8, 'cannot get closer, no jump: x=' + closer.x);
  const away = moveWithCollision(start, { x: -0.5, z: 0 }, [WALL_X10], HALL);
  assert.ok(near(away.x, 9.4, 1e-6), 'moving away is free, x=' + away.x);
  const along = moveWithCollision(start, { x: 0, z: 1 }, [WALL_X10], HALL);
  assert.ok(near(along.z, 11, 1e-6) && near(along.x, 9.9, 1e-6), 'sliding along is free');
});

test('a position exactly on a wall segment yields finite coordinates', () => {
  const p = moveWithCollision({ x: 10, z: 10 }, { x: 0.2, z: 0.1 }, [WALL_X10], HALL);
  assert.ok(finite(p), JSON.stringify(p));
  assert.ok(Math.hypot(p.x - 10, p.z - 10) <= 0.3, 'no teleport');
});

test('inside the hall margin near a boundary does not jump inward', () => {
  const p = moveWithCollision({ x: 0.1, z: 10 }, { x: 0, z: 0.5 }, [], HALL);
  assert.ok(near(p.x, 0.1) && near(p.z, 10.5), JSON.stringify(p));
  const q = moveWithCollision({ x: 0.1, z: 10 }, { x: -1, z: 0 }, [], HALL);
  assert.ok(q.x >= 0 && q.x <= 0.1 + 1e-9, 'never leaves, x=' + q.x);
});

test('never leaves the hall on any side', () => {
  const corners = [
    moveWithCollision({ x: 1, z: 1 }, { x: -9, z: -9 }, [], HALL),
    moveWithCollision({ x: 69, z: 18 }, { x: 9, z: 9 }, [], HALL)
  ];
  assert.ok(near(corners[0].x, 0.3) && near(corners[0].z, 0.3), JSON.stringify(corners[0]));
  assert.ok(near(corners[1].x, 69.7) && near(corners[1].z, HALL.width - 0.3), JSON.stringify(corners[1]));
});

test('cannot squeeze into the corner of two walls', () => {
  const walls = [wall(10, 5, 10, 15, 'a'), wall(10, 15, 20, 15, 'b')]; // L corner at (10,15)
  const p = moveWithCollision({ x: 9, z: 16 }, { x: 3, z: -3 }, walls, HALL);
  for (const w of walls) assert.ok(dist(p, w) >= 0.3 - 1e-9, 'dist ' + dist(p, w));
  assert.ok(finite(p));
});

test('walks around a wall end (rounded cap)', () => {
  const p = moveWithCollision({ x: 9.5, z: 4.5 }, { x: 1, z: 0 }, [WALL_X10], HALL);
  assert.ok(dist(p, WALL_X10) >= 0.3);
  assert.ok(p.x > 9.5, 'makes progress past the end, x=' + p.x);
});

test('honours a custom radius and degenerate walls', () => {
  const p = moveWithCollision({ x: 9, z: 10 }, { x: 2, z: 0 }, [WALL_X10, wall(30, 3, 30, 3, 'dot')], HALL, 0.5);
  assert.ok(near(p.x, 9.5, 1e-6), 'x=' + p.x);
});

test('does not mutate its inputs', () => {
  const pos = { x: 9.5, z: 10 };
  const delta = { x: 1, z: 0 };
  const walls = [wall(10, 5, 10, 15)];
  const snap = JSON.stringify({ pos, delta, walls });
  moveWithCollision(pos, delta, walls, HALL);
  assert.equal(JSON.stringify({ pos, delta, walls }), snap);
});

// ---- fixed obstacles: bar only, the WCs are doors in the wall (2026-11-30) ---

test('fixedObstacles: the four sides of the bar counter, nothing else', () => {
  const segs = fixedObstacles(CONFIG);
  assert.equal(segs.length, 4);
  const b = CONFIG.bar;
  for (const s of segs) {
    for (const [x, z] of [[s.x1, s.z1], [s.x2, s.z2]]) {
      assert.ok(near(Math.abs(x - b.x), b.w / 2) || near(Math.abs(z - b.z), b.d / 2), 'segment end on the bar outline');
      assert.ok(Math.abs(x - b.x) <= b.w / 2 + 1e-9 && Math.abs(z - b.z) <= b.d / 2 + 1e-9);
    }
  }
});

test('the walker can now stand where the old WC blocks were (up to the wall)', () => {
  const obstacles = fixedObstacles(CONFIG);
  for (const wc of CONFIG.wcs) {
    const p = moveWithCollision({ x: wc.x, z: 15 }, { x: 0, z: 5 }, obstacles, HALL);
    assert.ok(near(p.x, wc.x, 1e-6), 'no sideways push at ' + wc.id + ', x=' + p.x);
    assert.ok(near(p.z, HALL.width - 0.3, 1e-6), 'reaches the z=19.5 wall at ' + wc.id + ', z=' + p.z);
  }
});

test('the bar still blocks the walker', () => {
  const p = moveWithCollision({ x: CONFIG.bar.x, z: 15 }, { x: 0, z: 5 }, fixedObstacles(CONFIG), HALL);
  assert.ok(p.z <= CONFIG.bar.z - CONFIG.bar.d / 2 - 0.3 + 1e-6, 'stopped in front of the bar, z=' + p.z);
});

test('fixedObstacles does not mutate CONFIG', () => {
  const before = JSON.stringify(CONFIG);
  fixedObstacles(CONFIG);
  assert.equal(JSON.stringify(CONFIG), before);
});
