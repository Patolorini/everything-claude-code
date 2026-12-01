'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const GEOMETRY_PATH = path.join(__dirname, '../js/geometry.js');
const CONFIG_PATH = path.join(__dirname, '../js/config.js');
const G = require(GEOMETRY_PATH);
const EC = require(CONFIG_PATH);
const { CONFIG } = EC;
const HALL = CONFIG.hall;

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const wall = (id, standId, x1, z1, x2, z2) => ({ id, standId, x1, z1, x2, z2 });

// ---- snap ----------------------------------------------------------------

test('snap rounds to the step when enabled', () => {
  assert.equal(G.snap(1.234, 0.1, true), 1.2);
  assert.equal(G.snap(1.25, 0.1, true), 1.3);
  assert.equal(G.snap(5.8 + 6.8 * 3, 0.1, true), 26.2); // no float drift
  assert.equal(G.snap(-0.04, 0.1, true), 0);
  assert.equal(G.snap(7.3, 0.5, true), 7.5);
});

test('snap returns the input unchanged when disabled or step is not positive', () => {
  assert.equal(G.snap(1.234, 0.1, false), 1.234);
  assert.equal(G.snap(1.234, 0, true), 1.234);
});

// ---- clampToHall ---------------------------------------------------------

test('clampToHall clamps to the hall rectangle', () => {
  assert.deepEqual(G.clampToHall({ x: -5, z: 30 }, HALL), { x: 0, z: 19.5 });
  assert.deepEqual(G.clampToHall({ x: 80, z: -1 }, HALL), { x: 70, z: 0 });
  assert.deepEqual(G.clampToHall({ x: 10, z: 5 }, HALL), { x: 10, z: 5 });
});

test('clampToHall honours a margin and does not mutate its input', () => {
  const p = { x: -5, z: 30 };
  assert.deepEqual(G.clampToHall(p, HALL, 0.5), { x: 0.5, z: 19 });
  assert.deepEqual(p, { x: -5, z: 30 });
});

// ---- wallLength / isDegenerate -------------------------------------------

test('wallLength is the Euclidean segment length', () => {
  assert.equal(G.wallLength(wall('w', 's1', 0, 0, 3, 4)), 5);
});

test('isDegenerate is true below eps (default 0.05) and false otherwise', () => {
  assert.equal(G.isDegenerate(wall('w', 's1', 1, 1, 1.01, 1)), true);
  assert.equal(G.isDegenerate(wall('w', 's1', 1, 1, 1, 1)), true);
  assert.equal(G.isDegenerate(wall('w', 's1', 1, 1, 2, 1)), false);
  assert.equal(G.isDegenerate(wall('w', 's1', 1, 1, 1.3, 1), 0.5), true);
});

// ---- distPointToSegment --------------------------------------------------

test('distPointToSegment: perpendicular foot inside the segment', () => {
  assert.equal(G.distPointToSegment({ x: 0, z: 1 }, { x: -1, z: 0 }, { x: 1, z: 0 }), 1);
});

test('distPointToSegment: beyond an endpoint measures to that endpoint', () => {
  assert.equal(G.distPointToSegment({ x: 4, z: 4 }, { x: -1, z: 0 }, { x: 1, z: 0 }), 5);
});

test('distPointToSegment: zero-length segment is point distance', () => {
  assert.equal(G.distPointToSegment({ x: 3, z: 4 }, { x: 0, z: 0 }, { x: 0, z: 0 }), 5);
});

// ---- boardDistances ------------------------------------------------------

test('boardDistances with no walls: hallEdge 2 for a board at z=2, wall Infinity, nearestWallId null', () => {
  const board = { id: 'b1', x: 35, z: 2 };
  assert.deepEqual(G.boardDistances(board, [], HALL), { wall: Infinity, hallEdge: 2, nearestWallId: null });
});

test('boardDistances picks the nearest wall and the nearest hall edge', () => {
  const board = { id: 'b1', x: 1.5, z: 10 };
  const walls = [wall('far', 's1', 20, 0, 20, 19.5), wall('close', 's2', 3, 5, 3, 15)];
  const d = G.boardDistances(board, walls, HALL);
  assert.ok(near(d.wall, 1.5));
  assert.equal(d.nearestWallId, 'close');
  assert.ok(near(d.hallEdge, 1.5));
});

test('boardDistances measures from the footprint: a 0.6 x 0.3 board flush against a wall reads 0', () => {
  // Board centre 0.3 m from the wall x = 3, its 0.6 m width along X: edge touches the wall.
  const board = { id: 'b1', x: 2.7, z: 10, rot: 0, w: 0.6, d: 0.3 };
  const d = G.boardDistances(board, [wall('w', 's1', 3, 5, 3, 15)], HALL);
  assert.ok(near(d.wall, 0), 'wall ' + d.wall);
  assert.equal(d.nearestWallId, 'w');
});

test('boardDistances: wall gap measured from the nearest footprint edge, rotation honoured', () => {
  const walls = [wall('w', 's1', 3, 5, 3, 15)];
  const b = { id: 'b1', x: 1.5, z: 10, rot: 0, w: 0.6, d: 0.3 };
  assert.ok(near(G.boardDistances(b, walls, HALL).wall, 1.2, 1e-9)); // 3 - (1.5 + 0.3)
  const r = Object.assign({}, b, { rot: Math.PI / 2 }); // width now along Z
  assert.ok(near(G.boardDistances(r, walls, HALL).wall, 1.35, 1e-9)); // 3 - (1.5 + 0.15)
});

test('boardDistances: a wall overlapping or inside the footprint reads 0', () => {
  const b = { id: 'b1', x: 10, z: 10, rot: 0, w: 2, d: 2 };
  assert.equal(G.boardDistances(b, [wall('x', 's1', 9, 8, 9, 12)], HALL).wall, 0); // crosses
  assert.equal(G.boardDistances(b, [wall('i', 's1', 9.8, 10, 10.2, 10)], HALL).wall, 0); // inside
});

test('boardDistances: hallEdge is the footprint gap to the nearest hall edge (0 when touching)', () => {
  const b = { id: 'b1', x: 35, z: 2.15, rot: 0, w: 0.6, d: 0.3 };
  assert.ok(near(G.boardDistances(b, [], HALL).hallEdge, 2, 1e-9));
  const turned = { id: 'b2', x: 0.15, z: 10, rot: Math.PI / 2, w: 0.6, d: 0.3 };
  assert.ok(near(G.boardDistances(turned, [], HALL).hallEdge, 0, 1e-9));
});

// ---- clearanceWarnings ---------------------------------------------------

const EXITS = CONFIG.exits;

test('clearanceWarnings: wall crossing an exit opening yields an exit warning', () => {
  // exit-left-1 opening spans x 2.5..5.5 at z=0; this wall runs from z=0 to z=3 at x=4
  const walls = [wall('w1', 's1', 4, 0, 4, 3)];
  const ws = G.clearanceWarnings(walls, EXITS, 1.2);
  const exitWs = ws.filter((w) => w.kind === 'exit');
  assert.equal(exitWs.length, 1);
  assert.equal(typeof exitWs[0].x, 'number');
  assert.equal(typeof exitWs[0].z, 'number');
  assert.equal(typeof exitWs[0].value, 'number');
});

test('clearanceWarnings: a wall lying along the opening on the hall wall blocks it', () => {
  const walls = [wall('w1', 's1', 56, 19.5, 58, 19.5)];
  const ws = G.clearanceWarnings(walls, EXITS, 1.2);
  assert.equal(ws.filter((w) => w.kind === 'exit').length, 1);
});

test('clearanceWarnings: a wall farther than minGap from the opening is not an exit warning', () => {
  // Was "beside but not crossing" (walls 0.5 m away): since the final review
  // a wall closer than minGap to the opening blocks it, so these sit >= 1.2 m away.
  const walls = [wall('w1', 's1', 6.8, 0, 6.8, 3), wall('w2', 's1', 3, 1.5, 5, 1.5)];
  const ws = G.clearanceWarnings(walls, EXITS, 1.2);
  assert.equal(ws.filter((w) => w.kind === 'exit').length, 0);
});

test('clearanceWarnings: a wall parallel to exit-left-1 at z=0.3 blocks it (no crossing needed)', () => {
  const walls = [wall('w1', 's1', 2.5, 0.3, 5.5, 0.3)];
  assert.deepEqual(G.clearanceWarnings(walls, EXITS, 1.2), [{ kind: 'exit', x: 4, z: 0, value: 3 }]);
});

test('clearanceWarnings: the same parallel wall at z=1.5 does not block the exit', () => {
  const walls = [wall('w1', 's1', 2.5, 1.5, 5.5, 1.5)];
  assert.deepEqual(G.clearanceWarnings(walls, EXITS, 1.2), []);
});

test('clearanceWarnings: a wall crossing the opening is still blocked with the {kind, x, z, value} shape', () => {
  const walls = [wall('w1', 's1', 4, -1, 4, 3)];
  assert.deepEqual(G.clearanceWarnings(walls, EXITS, 1.2), [{ kind: 'exit', x: 4, z: 0, value: 3 }]);
});

test('clearanceWarnings: the exit distance uses minGap (0.3 m wall blocks at 1.2, not at 0.2)', () => {
  const walls = [wall('w1', 's1', 2.5, 0.3, 5.5, 0.3)];
  assert.equal(G.clearanceWarnings(walls, EXITS, 0.2).length, 0);
});

test('clearanceWarnings: parallel walls of different stands 1.0 m apart -> one gap warning, value 1.0', () => {
  const walls = [wall('a', 's1', 30, 5, 30, 10), wall('b', 's2', 31, 5, 31, 10)];
  const ws = G.clearanceWarnings(walls, EXITS, 1.2);
  assert.equal(ws.length, 1);
  assert.equal(ws[0].kind, 'gap');
  assert.equal(ws[0].value, 1.0);
  assert.ok(near(ws[0].x, 30.5));
  assert.ok(ws[0].z >= 5 && ws[0].z <= 10);
});

test('clearanceWarnings: parallel walls 1.5 m apart -> no warning', () => {
  const walls = [wall('a', 's1', 30, 5, 30, 10), wall('b', 's2', 31.5, 5, 31.5, 10)];
  assert.deepEqual(G.clearanceWarnings(walls, EXITS, 1.2), []);
});

test('clearanceWarnings: walls of the same stand never produce gap warnings', () => {
  const walls = [wall('a', 's1', 30, 5, 30, 10), wall('b', 's1', 31, 5, 31, 10)];
  assert.deepEqual(G.clearanceWarnings(walls, EXITS, 1.2), []);
});

test('clearanceWarnings: segment-to-segment distance (end to end), midpoint of closest points, 2-decimal value', () => {
  // collinear along X: a ends at x=10, b starts at x=10.73 -> gap 0.73
  const walls = [wall('a', 's1', 5, 8, 10, 8), wall('b', 's2', 10.73, 8, 15, 8)];
  const ws = G.clearanceWarnings(walls, EXITS, 1.2);
  assert.equal(ws.length, 1);
  assert.equal(ws[0].value, 0.73);
  assert.ok(near(ws[0].x, 10.365));
  assert.ok(near(ws[0].z, 8));
});

test('clearanceWarnings: crossing walls of different stands -> gap value 0 at the crossing', () => {
  const walls = [wall('a', 's1', 30, 5, 30, 10), wall('b', 's2', 28, 7, 32, 7)];
  const ws = G.clearanceWarnings(walls, EXITS, 1.2);
  assert.equal(ws.length, 1);
  assert.equal(ws[0].value, 0);
  assert.ok(near(ws[0].x, 30));
  assert.ok(near(ws[0].z, 7));
});

test('clearanceWarnings: minGap defaults to CONFIG.minGap', () => {
  const walls = [wall('a', 's1', 30, 5, 30, 10), wall('b', 's2', 31.1, 5, 31.1, 10)];
  assert.equal(G.clearanceWarnings(walls, EXITS).length, 1);
});

test('clearanceWarnings: initialLayout is clean', () => {
  assert.deepEqual(G.clearanceWarnings(EC.initialLayout().walls, EXITS, CONFIG.minGap), []);
});

// ---- linkRods ------------------------------------------------------------

test('linkRods on initialLayout().walls returns 8 rods linking consecutive stands via wall endpoints', () => {
  const walls = EC.initialLayout().walls;
  const rods = G.linkRods(walls);
  assert.equal(rods.length, 8);
  const endpoints = (standId) =>
    walls.filter((w) => w.standId === standId).flatMap((w) => [[w.x1, w.z1], [w.x2, w.z2]]);
  const isEndpointOf = (standId, x, z) => endpoints(standId).some(([ex, ez]) => ex === x && ez === z);
  rods.forEach((r, i) => {
    assert.equal(r.fromStandId, 's' + (i + 1));
    assert.equal(r.toStandId, 's' + (i + 2));
    assert.ok(isEndpointOf(r.fromStandId, r.x1, r.z1), `rod ${i} start not a wall endpoint`);
    assert.ok(isEndpointOf(r.toStandId, r.x2, r.z2), `rod ${i} end not a wall endpoint`);
    assert.ok(near(Math.hypot(r.x2 - r.x1, r.z2 - r.z1), 2.9, 1e-6), `rod ${i} not the nearest pair`);
  });
});

test('linkRods orders stands by min X, not by id, and picks the nearest endpoint pair', () => {
  const walls = [
    wall('b1', 'sB', 20, 0, 20, 5),
    wall('a1', 'sA', 0, 0, 0, 5),
    wall('a2', 'sA', 0, 5, 3, 5)
  ];
  const rods = G.linkRods(walls);
  assert.deepEqual(rods, [{ fromStandId: 'sA', toStandId: 'sB', x1: 3, z1: 5, x2: 20, z2: 5 }]);
});

test('linkRods with fewer than two stands returns []', () => {
  assert.deepEqual(G.linkRods([]), []);
  assert.deepEqual(G.linkRods([wall('a', 's1', 0, 0, 1, 0)]), []);
});

// ---- UMD -----------------------------------------------------------------

test('browser branch: merges into window.EC alongside config', () => {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(fs.readFileSync(CONFIG_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(GEOMETRY_PATH, 'utf8'), ctx);
  assert.equal(typeof ctx.window.EC.CONFIG, 'object');
  assert.equal(typeof ctx.window.EC.snap, 'function');
  assert.equal(typeof ctx.window.EC.clearanceWarnings, 'function');
  assert.equal(typeof ctx.window.EC.linkRods, 'function');
});
