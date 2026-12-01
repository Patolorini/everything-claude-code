'use strict';

// Power network ("Rete elettrica"): main boards are sources, stand boards are
// sub-sources fed through one cable (output -> input) from a powered board.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const P = require(path.join(__dirname, '../js/power.js'));
const { CONFIG, initialLayout } = require(path.join(__dirname, '../js/config.js'));
const { parseLayout, serialize } = require(path.join(__dirname, '../js/state.js'));

const main = (id, x, z) => ({ id, standId: null, kind: 'main', x, z, rot: 0, w: 0.6, d: 0.3, h: 1.2 });
const stand = (id, x, z, sid) => ({ id, standId: sid || 's1', kind: 'stand', x, z, rot: 0, w: 0.6, d: 0.3, h: 1.2 });
const cable = (id, fromBoardId, fromPort, toBoardId, toPort) => ({ id, fromBoardId, fromPort, toBoardId, toPort });
const layout = (boards, cables) => {
  const l = { version: 1, walls: [], boards };
  if (cables) l.cables = cables;
  return l;
};
const sorted = (a) => [...a].sort();

function assertValid(l) {
  const r = parseLayout(serialize(l));
  assert.ok(r.ok, 'layout must stay valid: ' + r.error);
  assert.deepEqual(r.layout.cables || [], l.cables || [], 'no cable is dropped by validation');
}

// ---- CONFIG.ports ------------------------------------------------------------

test('CONFIG.ports: main boards 4 outputs and no input, stand boards 1 input and 3 outputs', () => {
  assert.deepEqual(CONFIG.ports, { main: { outputs: 4, inputs: 0 }, stand: { outputs: 3, inputs: 1 } });
});

// ---- computePower --------------------------------------------------------------

test('main boards are always powered; a layout without cables powers only them', () => {
  const r = P.computePower(initialLayout());
  assert.deepEqual(sorted(r.powered), ['main-1', 'main-2']);
  assert.deepEqual(r.feeder, { 'main-1': 'main-1', 'main-2': 'main-2' });
  assert.deepEqual(r.liveCables, []);
});

test('a chain main -> s1 -> s2 powers both stand boards, fed by the main board', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8, 's2')],
    [cable('c1', 'm', 0, 'a', 0), cable('c2', 'a', 0, 'b', 0)]);
  const r = P.computePower(l);
  assert.deepEqual(sorted(r.powered), ['a', 'b', 'm']);
  assert.equal(r.feeder.a, 'm');
  assert.equal(r.feeder.b, 'm');
  assert.deepEqual(sorted(r.liveCables), ['c1', 'c2']);
});

test('an unconnected stand board is not powered and has no feeder', () => {
  const r = P.computePower(layout([main('m', 4, 19), stand('a', 6, 8)]));
  assert.deepEqual(r.powered, ['m']);
  assert.equal(r.feeder.a, undefined);
});

test('a cycle between two stand boards not fed by a main board stays off (no hang)', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)],
    [cable('c1', 'a', 0, 'b', 0), cable('c2', 'b', 0, 'a', 0)]);
  const r = P.computePower(l);
  assert.deepEqual(r.powered, ['m']);
  assert.deepEqual(r.liveCables, []);
});

test('two main boards each feed their own branch', () => {
  const l = layout([main('m1', 4, 19), main('m2', 66, 19), stand('a', 6, 8), stand('b', 60, 8), stand('c', 62, 8)],
    [cable('c1', 'm1', 0, 'a', 0), cable('c2', 'm2', 0, 'b', 0), cable('c3', 'b', 1, 'c', 0)]);
  const r = P.computePower(l);
  assert.deepEqual(sorted(r.powered), ['a', 'b', 'c', 'm1', 'm2']);
  assert.equal(r.feeder.a, 'm1');
  assert.equal(r.feeder.b, 'm2');
  assert.equal(r.feeder.c, 'm2');
});

test('a cable from an unpowered board is dead', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)], [cable('c1', 'a', 0, 'b', 0)]);
  assert.deepEqual(P.computePower(l).liveCables, []);
});

test('removing a cable switches every board downstream off', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8), stand('c', 20, 8)],
    [cable('c1', 'm', 0, 'a', 0), cable('c2', 'a', 0, 'b', 0), cable('c3', 'b', 0, 'c', 0)]);
  assert.equal(P.computePower(l).powered.length, 4);
  const r = P.removeCable(l, 'c1');
  assert.equal(r.ok, true);
  const after = P.computePower(r.layout);
  assert.deepEqual(after.powered, ['m']);
  assert.deepEqual(after.liveCables, []);
  // Removing the middle cable keeps the first board on.
  const mid = P.computePower(P.removeCable(l, 'c2').layout);
  assert.deepEqual(sorted(mid.powered), ['a', 'm']);
});

test('computePower tolerates cables to unknown boards and a layout without boards', () => {
  const r = P.computePower(layout([main('m', 4, 19)], [cable('c1', 'm', 0, 'ghost', 0)]));
  assert.deepEqual(r.powered, ['m']);
  assert.deepEqual(P.computePower({ version: 1, walls: [], boards: [] }), { powered: [], feeder: {}, liveCables: [] });
});

// ---- cableLength -----------------------------------------------------------------

test('cableLength: horizontal distance between the board centres, rounded to 2 decimals', () => {
  const l = layout([main('m', 4, 19.2), stand('a', 7.7, 8.5)], [cable('c1', 'm', 0, 'a', 0)]);
  // hypot(3.7, 10.7) = 11.3216...
  assert.equal(P.cableLength(l, l.cables[0]), 11.32);
  const l2 = layout([stand('a', 1, 1), stand('b', 4, 5)], [cable('c1', 'a', 0, 'b', 0)]);
  assert.equal(P.cableLength(l2, l2.cables[0]), 5);
  assert.equal(P.cableLength(l2, cable('x', 'a', 0, 'nope', 0)), null);
});

// ---- addCable --------------------------------------------------------------------

test('addCable uses the first free output of the source and the input of the target', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)]);
  const r1 = P.addCable(l, 'm', 'a');
  assert.equal(r1.ok, true);
  assert.equal(typeof r1.id, 'string');
  assert.deepEqual(r1.layout.cables, [cable(r1.id, 'm', 0, 'a', 0)]);
  const r2 = P.addCable(r1.layout, 'm', 'b');
  assert.equal(r2.ok, true);
  assert.notEqual(r2.id, r1.id);
  assert.deepEqual(r2.layout.cables[1], cable(r2.id, 'm', 1, 'b', 0));
  assertValid(r2.layout);
  // Ids are 'c<n>' and unique even after a removal.
  const r3 = P.removeCable(r2.layout, r1.id);
  const r4 = P.addCable(r3.layout, 'm', 'a');
  assert.equal(r4.ok, true);
  assert.equal(new Set(r4.layout.cables.map((c) => c.id)).size, 2);
  assert.match(r4.id, /^c\d+$/);
  assert.deepEqual(r4.layout.cables[1], cable(r4.id, 'm', 0, 'a', 0), 'the freed output 0 is reused');
});

test('addCable can force the ports with opts', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8)]);
  const r = P.addCable(l, 'm', 'a', { fromPort: 3, toPort: 0 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout.cables[0], cable(r.id, 'm', 3, 'a', 0));
  const bad = P.addCable(l, 'm', 'a', { fromPort: 4 });
  assert.equal(bad.ok, false);
  const bad2 = P.addCable(l, 'm', 'a', { toPort: 1 });
  assert.equal(bad2.ok, false);
  const busy = P.addCable(r.layout, 'm', 'a', { fromPort: 3 });
  assert.equal(busy.ok, false);
});

test('rule: no cable from a board to itself', () => {
  const r = P.addCable(layout([stand('a', 6, 8)]), 'a', 'a');
  assert.equal(r.ok, false);
  assert.match(r.error, /stesso/i);
});

test('rule: an input accepts one cable ("Quadro già alimentato da un altro cavo")', () => {
  const l = layout([main('m', 4, 19), main('m2', 66, 19), stand('a', 6, 8)], [cable('c1', 'm', 0, 'a', 0)]);
  const r = P.addCable(l, 'm2', 'a');
  assert.deepEqual(r, { ok: false, error: 'Quadro già alimentato da un altro cavo' });
});

test('rule: the same output cannot be used twice', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)], [cable('c1', 'm', 0, 'a', 0)]);
  const r = P.addCable(l, 'm', 'b', { fromPort: 0 });
  assert.equal(r.ok, false);
  assert.match(r.error, /uscita/i);
});

test('rule: a main board has no input ("Il quadro principale non ha ingressi")', () => {
  const l = layout([main('m', 4, 19), main('m2', 66, 19), stand('a', 6, 8)]);
  assert.deepEqual(P.addCable(l, 'a', 'm'), { ok: false, error: 'Il quadro principale non ha ingressi' });
  assert.deepEqual(P.addCable(l, 'm2', 'm'), { ok: false, error: 'Il quadro principale non ha ingressi' });
});

test('rule: a board with every output busy refuses ("Nessuna uscita libera")', () => {
  const boards = [stand('a', 6, 8), stand('b', 7, 8), stand('c', 8, 8), stand('d', 9, 8), stand('e', 10, 8)];
  let l = layout(boards);
  for (const t of ['b', 'c', 'd']) {
    const r = P.addCable(l, 'a', t);
    assert.equal(r.ok, true);
    l = r.layout;
  }
  assert.deepEqual(P.addCable(l, 'a', 'e'), { ok: false, error: 'Nessuna uscita libera' });
  // A main board has 4 outputs.
  let lm = layout([main('m', 4, 19), ...boards]);
  for (const t of ['a', 'b', 'c', 'd']) lm = P.addCable(lm, 'm', t).layout;
  assert.deepEqual(P.addCable(lm, 'm', 'e'), { ok: false, error: 'Nessuna uscita libera' });
});

test('addCable allows a loop between stand boards (it simply stays off)', () => {
  let l = layout([stand('a', 6, 8), stand('b', 14, 8)]);
  l = P.addCable(l, 'a', 'b').layout;
  const r = P.addCable(l, 'b', 'a');
  assert.equal(r.ok, true);
  assert.deepEqual(P.computePower(r.layout).powered, []);
});

test('addCable rejects unknown boards and bad arguments with an Italian error', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8)]);
  for (const [f, t] of [['ghost', 'a'], ['m', 'ghost'], [null, 'a'], ['m', 7]]) {
    const r = P.addCable(l, f, t);
    assert.equal(r.ok, false);
    assert.equal(typeof r.error, 'string');
    assert.ok(r.error.length > 0);
  }
  assert.equal(P.addCable(null, 'm', 'a').ok, false);
});

// ---- removeCable / removeBoardCables -------------------------------------------------

test('removeCable removes one cable; an unknown id is refused', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8)], [cable('c1', 'm', 0, 'a', 0)]);
  const r = P.removeCable(l, 'c1');
  assert.equal(r.ok, true);
  assert.deepEqual(r.layout.cables, []);
  assert.equal(P.removeCable(l, 'c9').ok, false);
  assert.equal(P.removeCable(layout([main('m', 4, 19)]), 'c1').ok, false);
});

test('removeBoardCables drops every cable to or from the board', () => {
  const boards = [main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)];
  const legal = layout(boards, [cable('c1', 'm', 0, 'a', 0), cable('c2', 'a', 0, 'b', 0)]);
  const r = P.removeBoardCables(legal, 'a');
  assert.deepEqual(r.layout.cables, []);
  const r2 = P.removeBoardCables(legal, 'b');
  assert.deepEqual(r2.layout.cables.map((c) => c.id), ['c1']);
  // A layout without cables stays without the key.
  const none = layout([main('m', 4, 19)]);
  assert.equal('cables' in P.removeBoardCables(none, 'm').layout, false);
});

// ---- non-mutation -----------------------------------------------------------------------

test('addCable, removeCable, removeBoardCables and computePower never mutate their input', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)], [cable('c1', 'm', 0, 'a', 0)]);
  const before = JSON.stringify(l);
  const cablesRef = l.cables;
  P.addCable(l, 'a', 'b');
  P.addCable(l, 'b', 'm');
  P.removeCable(l, 'c1');
  P.removeBoardCables(l, 'a');
  P.computePower(l);
  P.cableLength(l, l.cables[0]);
  assert.equal(JSON.stringify(l), before);
  assert.equal(l.cables, cablesRef);
  const r = P.addCable(l, 'a', 'b');
  assert.notEqual(r.layout, l);
  assert.notEqual(r.layout.cables, l.cables);
  assert.equal(r.layout.boards, l.boards, 'boards are shared, not copied');
});

// ---- colours ----------------------------------------------------------------------------

test('cable and LED colours: live cable bright yellow, dead dark red-brown, LED green / dark grey', () => {
  const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const [lr, lg, lb] = rgb(P.POWER_COLORS.cableLive);
  assert.ok(lr >= 200 && lg >= 170 && lb <= 80, 'live cable is bright yellow');
  const [dr, dg, db] = rgb(P.POWER_COLORS.cableDead);
  assert.ok(dr < 130 && dr > dg && dg >= db && dr - db >= 30, 'dead cable is dark red-brown');
  const [gr, gg, gb] = rgb(P.POWER_COLORS.ledOn);
  assert.ok(gg >= 180 && gg - Math.max(gr, gb) >= 100, 'lit LED is green');
  const [or, og, ob] = rgb(P.POWER_COLORS.ledOff);
  assert.ok(or === og && og === ob && or <= 0x50, 'unlit LED is dark grey');
});

// ---- texts ------------------------------------------------------------------------------

test('powerText: "Alimentato da <main>" / "Non alimentato" (main boards are sources)', () => {
  const l = layout([main('m', 4, 19), stand('a', 6, 8), stand('b', 14, 8)], [cable('c1', 'm', 0, 'a', 0)]);
  assert.equal(P.powerText(l, 'a'), 'Alimentato da m');
  assert.equal(P.powerText(l, 'b'), 'Non alimentato');
  assert.equal(P.powerText(l, 'm'), 'Fonte (quadro principale)');
  assert.equal(P.powerText(l, 'ghost'), null);
});

test('cableText: "from → to: 12,40 m"', () => {
  const l = layout([main('m', 4, 19.2), stand('a', 7.7, 8.5)], [cable('c1', 'm', 0, 'a', 0)]);
  assert.equal(P.cableText(l, l.cables[0]), 'm → a: 11,32 m');
  const l2 = layout([stand('a', 0, 0), stand('b', 12.4, 0)], [cable('c1', 'a', 0, 'b', 0)]);
  assert.equal(P.cableText(l2, l2.cables[0]), 'a → b: 12,40 m');
});
