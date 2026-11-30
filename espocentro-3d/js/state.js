/*
 * Espocentro Padiglione A - layout serialization, validation and local save.
 *
 * Consumes EC.CONFIG (hall), isDegenerate and clampToHall (geometry.js).
 *
 * - serialize(layout) -> string: JSON of the known Layout fields only
 *   (see config.js for Layout / Wall / Board). Throws on a non-layout input;
 *   saveLocal wraps it.
 * - parseLayout(text) -> {ok:true, layout} | {ok:false, error}. Never throws.
 *   Rejects: non-string input, invalid JSON, non-object root, version !== 1,
 *   walls/boards not arrays, non-object elements, ids that are not non-empty
 *   strings, duplicate ids (within walls, within boards; checked before any
 *   wall is dropped), wall standId not a string, board standId not a string
 *   or null, kind not 'main'|'stand', numbers that are not finite (no
 *   coercion: "1" is rejected; 1e999 parses to Infinity and is rejected),
 *   board w/d/h <= 0. Any rejection rejects the whole document.
 *   Normalises: unknown fields are stripped; wall endpoints and board centres
 *   are clamped to the hall (margin 0); walls that are degenerate after
 *   clamping are dropped. Returns fresh objects; the input is never mutated.
 * - saveLocal(layout, storage) -> {ok:true} | {ok:false, error}: validates
 *   first (an invalid layout writes nothing), then stores the normalised
 *   layout with storage.setItem(STORAGE_KEY).
 * - loadLocal(storage) -> parseLayout result; ok:false when nothing is stored.
 *   Both never throw, whatever storage does.
 *
 * Classic script with a UMD tail: module.exports in Node, merged into
 * window.EC in the browser. Dependencies are resolved at call time, so it
 * may load before config.js and geometry.js.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'espocentro-padiglione-a-v1';
  var VERSION = 1;
  var WALL_NUMS = ['x1', 'z1', 'x2', 'z2'];
  var BOARD_NUMS = ['x', 'z', 'rot', 'w', 'd', 'h'];

  // Resolved at call time so browser script order cannot leave them undefined.
  function deps() {
    if (typeof module !== 'undefined') {
      var g = require('./geometry.js');
      return { hall: require('./config.js').CONFIG.hall, clampToHall: g.clampToHall, isDegenerate: g.isDegenerate };
    }
    var EC = window.EC;
    return { hall: EC.CONFIG.hall, clampToHall: EC.clampToHall, isDegenerate: EC.isDegenerate };
  }

  function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function isId(v) {
    return typeof v === 'string' && v.length > 0;
  }

  function isFiniteNumber(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function pickWall(w) {
    return { id: w.id, standId: w.standId, x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2 };
  }

  function pickBoard(b) {
    return { id: b.id, standId: b.standId, kind: b.kind, x: b.x, z: b.z, rot: b.rot, w: b.w, d: b.d, h: b.h };
  }

  function serialize(layout) {
    return JSON.stringify({
      version: layout.version,
      walls: layout.walls.map(pickWall),
      boards: layout.boards.map(pickBoard)
    });
  }

  // Returns an error string for the first problem, or null.
  function checkNumbers(obj, keys, where) {
    for (var i = 0; i < keys.length; i++) {
      if (!isFiniteNumber(obj[keys[i]])) return where + '.' + keys[i] + ' must be a finite number';
    }
    return null;
  }

  function checkWall(w, where, seen) {
    if (!isObject(w)) return where + ' must be an object';
    if (!isId(w.id)) return where + '.id must be a non-empty string';
    if (seen[w.id]) return 'duplicate wall id "' + w.id + '"';
    seen[w.id] = true;
    if (typeof w.standId !== 'string') return where + '.standId must be a string';
    return checkNumbers(w, WALL_NUMS, where);
  }

  function checkBoard(b, where, seen) {
    if (!isObject(b)) return where + ' must be an object';
    if (!isId(b.id)) return where + '.id must be a non-empty string';
    if (seen[b.id]) return 'duplicate board id "' + b.id + '"';
    seen[b.id] = true;
    if (b.standId !== null && typeof b.standId !== 'string') return where + '.standId must be a string or null';
    if (b.kind !== 'main' && b.kind !== 'stand') return where + ".kind must be 'main' or 'stand'";
    var err = checkNumbers(b, BOARD_NUMS, where);
    if (err) return err;
    if (!(b.w > 0 && b.d > 0 && b.h > 0)) return where + ' w, d and h must be greater than 0';
    return null;
  }

  function fail(error) {
    return { ok: false, error: error };
  }

  function parseUnsafe(text) {
    if (typeof text !== 'string') return fail('layout text must be a string');
    if (text.trim() === '') return fail('layout text is empty');
    var doc;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      return fail('layout is not valid JSON: ' + e.message);
    }
    if (!isObject(doc)) return fail('layout must be a JSON object');
    if (doc.version !== VERSION) return fail('unsupported layout version ' + JSON.stringify(doc.version) + ' (expected ' + VERSION + ')');
    if (!Array.isArray(doc.walls)) return fail('layout.walls must be an array');
    if (!Array.isArray(doc.boards)) return fail('layout.boards must be an array');

    var err;
    var seen = Object.create(null);
    for (var i = 0; i < doc.walls.length; i++) {
      if ((err = checkWall(doc.walls[i], 'walls[' + i + ']', seen))) return fail(err);
    }
    seen = Object.create(null);
    for (var j = 0; j < doc.boards.length; j++) {
      if ((err = checkBoard(doc.boards[j], 'boards[' + j + ']', seen))) return fail(err);
    }

    var d = deps();
    var walls = [];
    doc.walls.forEach(function (raw) {
      var w = pickWall(raw);
      var a = d.clampToHall({ x: w.x1, z: w.z1 }, d.hall, 0);
      var b = d.clampToHall({ x: w.x2, z: w.z2 }, d.hall, 0);
      w.x1 = a.x; w.z1 = a.z; w.x2 = b.x; w.z2 = b.z;
      if (!d.isDegenerate(w)) walls.push(w);
    });
    var boards = doc.boards.map(function (raw) {
      var b = pickBoard(raw);
      var p = d.clampToHall({ x: b.x, z: b.z }, d.hall, 0);
      b.x = p.x; b.z = p.z;
      return b;
    });
    return { ok: true, layout: { version: VERSION, walls: walls, boards: boards } };
  }

  function parseLayout(text) {
    try {
      return parseUnsafe(text);
    } catch (e) {
      return fail('could not read layout: ' + message(e));
    }
  }

  function message(e) {
    return e && e.message ? e.message : String(e);
  }

  function saveLocal(layout, storage) {
    try {
      if (!storage || typeof storage.setItem !== 'function') return fail('local storage is not available');
      var text = serialize(layout);
      var check = parseLayout(text);
      if (!check.ok) return fail('refusing to save an invalid layout: ' + check.error);
      storage.setItem(STORAGE_KEY, serialize(check.layout));
      return { ok: true };
    } catch (e) {
      return fail('could not save layout: ' + message(e));
    }
  }

  function loadLocal(storage) {
    try {
      if (!storage || typeof storage.getItem !== 'function') return fail('local storage is not available');
      var text = storage.getItem(STORAGE_KEY);
      if (text === null || text === undefined) return fail('no saved layout');
      return parseLayout(text);
    } catch (e) {
      return fail('could not load layout: ' + message(e));
    }
  }

  var API = {
    STORAGE_KEY: STORAGE_KEY,
    serialize: serialize,
    parseLayout: parseLayout,
    saveLocal: saveLocal,
    loadLocal: loadLocal
  };

  if (typeof module !== 'undefined') module.exports = API; else window.EC = Object.assign(window.EC || {}, API);
})();
