'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const STATE_PATH = path.join(__dirname, '../js/state.js');
const GEOMETRY_PATH = path.join(__dirname, '../js/geometry.js');
const CONFIG_PATH = path.join(__dirname, '../js/config.js');
const S = require(STATE_PATH);
const EC = require(CONFIG_PATH);

const wall = (id, standId, x1, z1, x2, z2) => ({ id, standId, x1, z1, x2, z2 });
const board = (id, over) => Object.assign(
  { id, standId: 's1', kind: 'stand', x: 10, z: 5, rot: 0, w: 0.6, d: 0.3, h: 1.2 }, over || {});
const layout = (walls, boards) => ({ version: 1, walls: walls || [], boards: boards || [] });
const text = (obj) => JSON.stringify(obj);

function assertRejected(result) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.error, 'string');
  assert.ok(result.error.length > 0, 'error message must not be empty');
  assert.equal('layout' in result, false);
}

function fakeStorage(opts) {
  const o = opts || {};
  const data = Object.create(null);
  return {
    data,
    getItem(k) {
      if (o.getThrows) throw new Error('SecurityError');
      return k in data ? data[k] : null;
    },
    setItem(k, v) {
      if (o.setThrows) throw new Error('QuotaExceededError');
      data[k] = String(v);
    }
  };
}

// ---- serialize / parseLayout round trip ------------------------------------

test('round trip: parseLayout(serialize(L)) equals L for the initial layout', () => {
  const L = EC.initialLayout();
  const r = S.parseLayout(S.serialize(L));
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout, L);
});

test('serialize returns a JSON string and does not mutate the input', () => {
  const L = EC.initialLayout();
  const before = JSON.stringify(L);
  const s = S.serialize(L);
  assert.equal(typeof s, 'string');
  assert.equal(JSON.parse(s).version, 1);
  assert.equal(JSON.stringify(L), before);
});

test('parseLayout returns fresh objects, not aliases of the parsed input', () => {
  const L = layout([wall('a', 's1', 1, 1, 3, 1)], [board('b')]);
  const r = S.parseLayout(text(L));
  r.layout.walls[0].x1 = 99;
  assert.equal(S.parseLayout(text(L)).layout.walls[0].x1, 1);
});

// ---- rejection of bad documents ----------------------------------------

test('rejects empty, truncated and other-version JSON', () => {
  assertRejected(S.parseLayout(''));
  assertRejected(S.parseLayout('{'));
  assertRejected(S.parseLayout('{"version":2}'));
  assertRejected(S.parseLayout(text({ version: 2, walls: [], boards: [] })));
  assertRejected(S.parseLayout(text({ version: '1', walls: [], boards: [] })));
});

test('rejects non-object top-level JSON', () => {
  ['null', '[]', '5', '"x"', 'true'].forEach((t) => assertRejected(S.parseLayout(t)));
});

test('rejects non-string input without throwing', () => {
  [undefined, null, 5, {}, [], Symbol('x')].forEach((v) => {
    assert.doesNotThrow(() => S.parseLayout(v));
    assertRejected(S.parseLayout(v));
  });
});

test('rejects missing or non-array walls/boards', () => {
  assertRejected(S.parseLayout(text({ version: 1, boards: [] })));
  assertRejected(S.parseLayout(text({ version: 1, walls: [] })));
  assertRejected(S.parseLayout(text({ version: 1, walls: {}, boards: [] })));
  assertRejected(S.parseLayout(text({ version: 1, walls: [], boards: 'x' })));
});

test('rejects a wall with a non-numeric coordinate (x1:"a")', () => {
  const r = S.parseLayout(text(layout([wall('a', 's1', 'a', 1, 3, 1)])));
  assertRejected(r);
  assert.match(r.error, /walls\[0\]\.x1/);
});

test('rejects numeric strings rather than coercing them', () => {
  assertRejected(S.parseLayout(text(layout([wall('a', 's1', '1', 1, 3, 1)]))));
  assertRejected(S.parseLayout(text(layout([], [board('b', { x: '10' })]))));
});

test('rejects non-finite numbers (1e999 parses to Infinity)', () => {
  const t = '{"version":1,"walls":[{"id":"a","standId":"s1","x1":1e999,"z1":1,"x2":3,"z2":1}],"boards":[]}';
  assertRejected(S.parseLayout(t));
  const tb = '{"version":1,"walls":[],"boards":[{"id":"b","standId":null,"kind":"main","x":1,"z":1,"rot":-1e999,"w":1,"d":1,"h":1}]}';
  assertRejected(S.parseLayout(tb));
});

test('rejects null or non-object array elements', () => {
  assertRejected(S.parseLayout(text(layout([null]))));
  assertRejected(S.parseLayout(text(layout([], [5]))));
});

test('rejects walls with missing or non-string id / standId', () => {
  const w = wall('a', 's1', 1, 1, 3, 1);
  assertRejected(S.parseLayout(text(layout([Object.assign({}, w, { id: 7 })]))));
  assertRejected(S.parseLayout(text(layout([Object.assign({}, w, { id: '' })]))));
  assertRejected(S.parseLayout(text(layout([Object.assign({}, w, { standId: null })]))));
  const noId = Object.assign({}, w);
  delete noId.id;
  assertRejected(S.parseLayout(text(layout([noId]))));
});

test('rejects boards with bad id, standId, kind or size', () => {
  assertRejected(S.parseLayout(text(layout([], [board(3)]))));
  assertRejected(S.parseLayout(text(layout([], [board('b', { standId: 4 })]))));
  assertRejected(S.parseLayout(text(layout([], [board('b', { kind: 'poster' })]))));
  assertRejected(S.parseLayout(text(layout([], [board('b', { w: 0 })]))));
  assertRejected(S.parseLayout(text(layout([], [board('b', { h: -1 })]))));
});

test('rejects duplicate wall ids and duplicate board ids', () => {
  const r1 = S.parseLayout(text(layout([wall('a', 's1', 1, 1, 3, 1), wall('a', 's1', 3, 1, 3, 4)])));
  assertRejected(r1);
  assert.match(r1.error, /duplicate/i);
  const r2 = S.parseLayout(text(layout([], [board('b'), board('b', { x: 20 })])));
  assertRejected(r2);
  assert.match(r2.error, /duplicate/i);
});

test('duplicate check sees walls that would be dropped as degenerate', () => {
  assertRejected(S.parseLayout(text(layout([wall('a', 's1', 1, 1, 1, 1), wall('a', 's1', 1, 1, 3, 1)]))));
});

test('one bad element rejects the whole layout (no half-apply)', () => {
  const walls = [wall('a', 's1', 1, 1, 3, 1), wall('b', 's1', 3, 1, NaN, 4)];
  assertRejected(S.parseLayout(JSON.stringify(layout(walls)).replace('null', 'NaN')));
  assertRejected(S.parseLayout(text(layout([wall('a', 's1', 1, 1, 3, 1)], [board('b'), board('c', { kind: 'x' })]))));
});

// ---- normalisation of accepted documents -----------------------------------

test('drops a zero-length wall', () => {
  const r = S.parseLayout(text(layout([wall('a', 's1', 2, 2, 2, 2), wall('b', 's1', 1, 1, 3, 1)])));
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout.walls.map((w) => w.id), ['b']);
});

test('clamps a wall at x = -3 to 0', () => {
  const r = S.parseLayout(text(layout([wall('a', 's1', -3, 1, 3, 1)])));
  assert.equal(r.ok, true);
  assert.equal(r.layout.walls[0].x1, 0);
  assert.equal(r.layout.walls[0].x2, 3);
});

test('clamps wall endpoints to the far hall edges', () => {
  const r = S.parseLayout(text(layout([wall('a', 's1', 60, 25, 80, 10)])));
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout.walls[0], wall('a', 's1', 60, 19.5, 70, 10));
});

test('a wall entirely outside the hall collapses and is dropped', () => {
  const r = S.parseLayout(text(layout([wall('a', 's1', -5, 1, -2, 1)])));
  assert.equal(r.ok, true);
  assert.equal(r.layout.walls.length, 0);
});

test('clamps board centres to the hall', () => {
  const r = S.parseLayout(text(layout([], [board('b', { x: -1, z: 30 })])));
  assert.equal(r.ok, true);
  assert.equal(r.layout.boards[0].x, 0);
  assert.equal(r.layout.boards[0].z, 19.5);
});

test('ignores and strips unknown extra fields', () => {
  const doc = layout([Object.assign(wall('a', 's1', 1, 1, 3, 1), { colour: 'red' })],
    [Object.assign(board('b'), { note: 'hi' })]);
  doc.author = 'me';
  const r = S.parseLayout(text(doc));
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.layout).sort(), ['boards', 'version', 'walls']);
  assert.deepEqual(r.layout.walls[0], wall('a', 's1', 1, 1, 3, 1));
  assert.deepEqual(r.layout.boards[0], board('b'));
});

test('accepts main boards with standId null and an empty layout', () => {
  const r = S.parseLayout(text(layout([], [board('m', { standId: null, kind: 'main' })])));
  assert.equal(r.ok, true);
  assert.equal(r.layout.boards[0].standId, null);
  assert.equal(S.parseLayout(text(layout())).ok, true);
});

// ---- localStorage ----------------------------------------------------------

test('STORAGE_KEY is espocentro-padiglione-a-v1', () => {
  assert.equal(S.STORAGE_KEY, 'espocentro-padiglione-a-v1');
});

test('saveLocal then loadLocal round-trips under the storage key', () => {
  const st = fakeStorage();
  const L = EC.initialLayout();
  assert.deepEqual(S.saveLocal(L, st), { ok: true });
  assert.deepEqual(Object.keys(st.data), ['espocentro-padiglione-a-v1']);
  const r = S.loadLocal(st);
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout, L);
});

test('saveLocal with a throwing setItem returns ok:false without throwing', () => {
  let r;
  assert.doesNotThrow(() => { r = S.saveLocal(EC.initialLayout(), fakeStorage({ setThrows: true })); });
  assertRejected(r);
});

test('saveLocal refuses an invalid layout and writes nothing', () => {
  const st = fakeStorage();
  assertRejected(S.saveLocal({ version: 1, walls: [wall('a', 's1', 'x', 1, 2, 1)], boards: [] }, st));
  assertRejected(S.saveLocal(null, st));
  // A BigInt makes JSON.stringify throw inside serialize.
  const unserializable = layout([wall('a', 's1', 1n, 1, 3, 1)]);
  assert.doesNotThrow(() => S.saveLocal(unserializable, st));
  assertRejected(S.saveLocal(unserializable, st));
  assert.deepEqual(Object.keys(st.data), []);
});

test('saveLocal and loadLocal with missing storage return ok:false', () => {
  [null, undefined, {}].forEach((st) => {
    assert.doesNotThrow(() => S.saveLocal(EC.initialLayout(), st));
    assertRejected(S.saveLocal(EC.initialLayout(), st));
    assert.doesNotThrow(() => S.loadLocal(st));
    assertRejected(S.loadLocal(st));
  });
});

test('loadLocal on empty storage returns ok:false', () => {
  assertRejected(S.loadLocal(fakeStorage()));
});

test('loadLocal with a throwing getItem returns ok:false without throwing', () => {
  let r;
  assert.doesNotThrow(() => { r = S.loadLocal(fakeStorage({ getThrows: true })); });
  assertRejected(r);
});

test('loadLocal rejects corrupt stored text', () => {
  const st = fakeStorage();
  st.data['espocentro-padiglione-a-v1'] = '{"version":1,"walls":[';
  assertRejected(S.loadLocal(st));
});

// ---- browser branch ----------------------------------------------------------

test('browser branch: works when loaded before config.js and geometry.js', () => {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(fs.readFileSync(STATE_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(CONFIG_PATH, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(GEOMETRY_PATH, 'utf8'), ctx);
  const W = ctx.window.EC;
  assert.equal(typeof W.parseLayout, 'function');
  assert.equal(typeof W.CONFIG, 'object');
  const r = W.parseLayout(W.serialize(W.initialLayout()));
  assert.equal(r.ok, true);
  assert.equal(r.layout.walls.length, 36);
  const c = W.parseLayout('{"version":1,"walls":[{"id":"a","standId":"s1","x1":-3,"z1":1,"x2":3,"z2":1}],"boards":[]}');
  assert.equal(c.layout.walls[0].x1, 0);
});

test('saveLocal stores the normalised (clamped, stripped) layout', () => {
  const st = fakeStorage();
  const L = layout([Object.assign(wall('a', 's1', -3, 1, 3, 1), { extra: 1 })]);
  assert.deepEqual(S.saveLocal(L, st), { ok: true });
  assert.deepEqual(JSON.parse(st.data['espocentro-padiglione-a-v1']).walls[0], wall('a', 's1', 0, 1, 3, 1));
  assert.equal(L.walls[0].x1, -3, 'input is not mutated');
});

// ---- cables (power network) ----------------------------------------------------

const mainB = (id) => board(id, { standId: null, kind: 'main', x: 4, z: 19 });
const cab = (id, fromBoardId, fromPort, toBoardId, toPort) => ({ id, fromBoardId, fromPort, toBoardId, toPort });
const withCables = (boards, cables) => Object.assign(layout([], boards), { cables });

test('cables: round trip keeps them; a layout without cables stays without the key', () => {
  const L = withCables([mainB('m'), board('a'), board('b', { x: 14 })],
    [cab('c1', 'm', 0, 'a', 0), cab('c2', 'a', 2, 'b', 0)]);
  const r = S.parseLayout(S.serialize(L));
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout, L);
  const st = fakeStorage();
  assert.deepEqual(S.saveLocal(L, st), { ok: true });
  assert.deepEqual(S.loadLocal(st).layout.cables, L.cables);
  const plain = S.parseLayout(S.serialize(layout([], [board('a')])));
  assert.equal('cables' in plain.layout, false);
  assert.equal('cables' in JSON.parse(S.serialize(layout([], [board('a')]))), false);
  // Unknown cable fields are stripped.
  const extra = withCables([mainB('m'), board('a')], [Object.assign(cab('c1', 'm', 0, 'a', 0), { colour: 'red' })]);
  assert.deepEqual(S.parseLayout(text(extra)).layout.cables, [cab('c1', 'm', 0, 'a', 0)]);
});

test('cables: corrupt cables are dropped silently on load (first one wins)', () => {
  const boards = [mainB('m'), mainB('m2'), board('a'), board('b', { x: 14 }), board('c', { x: 18 })];
  const r = S.parseLayout(text(withCables(boards, [
    cab('c1', 'm', 0, 'a', 0), // kept
    cab('c2', 'ghost', 0, 'b', 0), // unknown source
    cab('c3', 'm', 1, 'ghost', 0), // unknown target
    cab('c4', 'b', 0, 'b', 0), // self-loop
    cab('c5', 'a', 0, 'm2', 0), // main board target
    cab('c6', 'm', 4, 'b', 0), // main board has outputs 0..3
    cab('c7', 'a', 0, 'b', 1), // stand board has one input (0)
    cab('c8', 'm', -1, 'b', 0), // negative port
    cab('c9', 'm2', 0, 'a', 0), // a's input already used by c1
    cab('c10', 'm', 0, 'b', 0), // m output 0 already used by c1
    cab('c11', 'a', 2, 'b', 0), // kept
    cab('c12', 'a', 3, 'c', 0) // stand board has outputs 0..2
  ])));
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout.cables.map((c) => c.id), ['c1', 'c11']);
});

test('cables: malformed cables reject the whole document', () => {
  const boards = [mainB('m'), board('a')];
  const good = cab('c1', 'm', 0, 'a', 0);
  const cases = [
    Object.assign(layout([], boards), { cables: 'nope' }),
    Object.assign(layout([], boards), { cables: {} }),
    withCables(boards, [null]),
    withCables(boards, [[1]]),
    withCables(boards, [Object.assign({}, good, { id: '' })]),
    withCables(boards, [Object.assign({}, good, { id: 7 })]),
    withCables(boards, [Object.assign({}, good, { fromBoardId: 1 })]),
    withCables(boards, [Object.assign({}, good, { toBoardId: null })]),
    withCables(boards, [Object.assign({}, good, { fromPort: '0' })]),
    withCables(boards, [Object.assign({}, good, { toPort: 0.5 })]),
    withCables(boards, [Object.assign({}, good, { fromPort: Infinity })]),
    withCables(boards, [good, Object.assign({}, good, { fromPort: 1 })]) // duplicate id
  ];
  for (const doc of cases) assertRejected(S.parseLayout(text(doc)));
  // 1e999 parses to Infinity: rejected too.
  assertRejected(S.parseLayout('{"version":1,"walls":[],"boards":[],"cables":[{"id":"c","fromBoardId":"a","fromPort":1e999,"toBoardId":"b","toPort":0}]}'));
});

test('cables: an empty cables array survives the round trip', () => {
  const L = withCables([board('a')], []);
  assert.deepEqual(S.parseLayout(S.serialize(L)).layout, L);
});
