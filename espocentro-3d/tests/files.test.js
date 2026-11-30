'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const F = require(path.join(__dirname, '../js/files.js'));
const S = require(path.join(__dirname, '../js/state.js'));
const { initialLayout } = require(path.join(__dirname, '../js/config.js'));

function memoryStorage() {
  const data = Object.create(null);
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; }
  };
}
const throwing = {
  getItem() { throw new Error('denied'); },
  setItem() { throw new Error('quota'); },
  removeItem() { throw new Error('denied'); }
};

// ---- keys ------------------------------------------------------------------

test('the autosave key is distinct from the Salva key', () => {
  assert.equal(typeof F.AUTOSAVE_KEY, 'string');
  assert.notEqual(F.AUTOSAVE_KEY, S.STORAGE_KEY);
  assert.equal(F.FILE_NAME, 'espocentro-layout.json');
});

// ---- keyedStorage ------------------------------------------------------------

test('keyedStorage makes saveLocal/loadLocal use another key', () => {
  const st = memoryStorage();
  const auto = F.keyedStorage(st, F.AUTOSAVE_KEY);
  assert.deepEqual(S.saveLocal(initialLayout(), auto), { ok: true });
  assert.equal(st.getItem(S.STORAGE_KEY), null, 'the Salva slot must stay empty');
  assert.equal(typeof st.getItem(F.AUTOSAVE_KEY), 'string');
  const back = S.loadLocal(auto);
  assert.equal(back.ok, true);
  assert.equal(back.layout.walls.length, 36);
});

test('keyedStorage over a missing or throwing storage still never breaks loadLocal/saveLocal', () => {
  for (const st of [null, undefined, throwing, {}]) {
    const auto = F.keyedStorage(st, F.AUTOSAVE_KEY);
    assert.equal(S.saveLocal(initialLayout(), auto).ok, false);
    assert.equal(S.loadLocal(auto).ok, false);
  }
});

// ---- safeStorage / hasSaved -------------------------------------------------------

test('safeStorage returns null when the localStorage getter throws or is missing', () => {
  const win = {};
  Object.defineProperty(win, 'localStorage', { get() { throw new Error('SecurityError'); } });
  assert.equal(F.safeStorage(win), null);
  assert.equal(F.safeStorage({}), null);
  assert.equal(F.safeStorage(null), null);
  const st = memoryStorage();
  assert.equal(F.safeStorage({ localStorage: st }), st);
});

test('hasSaved is true only for a stored string and never throws', () => {
  const st = memoryStorage();
  assert.equal(F.hasSaved(st, 'k'), false);
  st.setItem('k', '{bad');
  assert.equal(F.hasSaved(st, 'k'), true);
  assert.equal(F.hasSaved(throwing, 'k'), false);
  assert.equal(F.hasSaved(null, 'k'), false);
});

// ---- debounce ------------------------------------------------------------------

test('debounce runs once, after the last call, and swallows errors', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let n = 0;
    const d = F.debounce(() => { n++; throw new Error('boom'); }, 500);
    d(); d();
    mock.timers.tick(499);
    d();
    mock.timers.tick(499);
    assert.equal(n, 0);
    mock.timers.tick(1);
    assert.equal(n, 1);
    mock.timers.tick(2000);
    assert.equal(n, 1);
  } finally {
    mock.timers.reset();
  }
});

test('debounce.flush runs a pending call now and nothing when idle', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let n = 0;
    const d = F.debounce(() => { n++; }, 500);
    d.flush();
    assert.equal(n, 0);
    d();
    d.flush();
    assert.equal(n, 1);
    mock.timers.tick(1000);
    assert.equal(n, 1);
  } finally {
    mock.timers.reset();
  }
});

// ---- loadMessage -----------------------------------------------------------------

test('loadErrorText prefixes the parser error and keeps it as plain text', () => {
  const r = S.parseLayout('{bad');
  const t = F.loadErrorText(r.error);
  assert.ok(t.startsWith('Caricamento non riuscito: '), t);
  assert.ok(t.includes('not valid JSON'), t);
  assert.equal(F.loadErrorText('<img src=x>'), 'Caricamento non riuscito: <img src=x>');
});
