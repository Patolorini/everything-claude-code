/*
 * Espocentro Padiglione A - layout serialization, validation and local save.
 *
 * Consumes EC.CONFIG (hall), isDegenerate and clampToHall (geometry.js),
 * sanitizeCables (power.js, only for a layout with cables).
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
 *   board w/d/h <= 0, wall j1 / j2 present but not a non-empty string.
 *   Cables (optional layout.cables, see config.js / power.js): rejected when
 *   cables is present but not an array, an element is not an object, id /
 *   fromBoardId / toBoardId are not non-empty strings, ports are not
 *   integers, or two cables share an id. Cables that break the network rules
 *   (unknown board, self-loop, main board target, port out of range, a port
 *   used twice: the first cable wins) are dropped silently
 *   (power.js sanitizeCables). Without cables in the input the output has no
 *   cables key either; serialize writes it only when layout.cables is an
 *   array.
 *   Any rejection rejects the whole document.
 *   Normalises: unknown fields are stripped; wall endpoints and board centres
 *   are clamped to the hall (margin 0); walls that are degenerate after
 *   clamping are dropped. Joints (wall j1 / j2, see config.js) are kept
 *   when their 2+ endpoints coincide within 0.05 m (they are then made
 *   exact); a joint with one endpoint, with both ends of one wall or with
 *   endpoints farther apart is dropped silently (fields removed). Returns
 *   fresh objects; the input is never mutated.
 * - migrateLegacyJoints(layout) -> {layout, joints}: migration of layouts
 *   with no joints at all (saved before joints existed, or every link
 *   removed with Scollega), run by files.js after every load
 *   (boot autosave restore, Carica, Carica da file) - never by parseLayout,
 *   so saving never re-joins walls the user unlinked. Only when no wall has
 *   j1 / j2 at all: endpoints of walls of the SAME stand that coincide within
 *   0.05 m are joined ('j-<stand>-<n>', ids in use skipped); a cluster that
 *   normaliseJoints would reject (e.g. a wall would become degenerate) is
 *   skipped as a whole. joints = joints created; 0 returns the input layout.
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
  var JOINT_KEYS = ['j1', 'j2'];
  var JOINT_TOL = 0.05; // m: endpoints of one joint must coincide within this

  // Resolved at call time so browser script order cannot leave them undefined.
  function deps() {
    if (typeof module !== 'undefined') {
      var g = require('./geometry.js');
      return { hall: require('./config.js').CONFIG.hall, clampToHall: g.clampToHall, isDegenerate: g.isDegenerate, sanitizeCables: require('./power.js').sanitizeCables };
    }
    var EC = window.EC;
    return { hall: EC.CONFIG.hall, clampToHall: EC.clampToHall, isDegenerate: EC.isDegenerate, sanitizeCables: EC.powerCore && EC.powerCore.sanitizeCables };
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

  // Joint fields are copied only when present: no "j1: undefined" keys.
  function pickWall(w) {
    var out = { id: w.id, standId: w.standId, x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2 };
    if (w.j1 !== undefined) out.j1 = w.j1;
    if (w.j2 !== undefined) out.j2 = w.j2;
    return out;
  }

  function pickBoard(b) {
    return { id: b.id, standId: b.standId, kind: b.kind, x: b.x, z: b.z, rot: b.rot, w: b.w, d: b.d, h: b.h };
  }

  function pickCable(c) {
    return { id: c.id, fromBoardId: c.fromBoardId, fromPort: c.fromPort, toBoardId: c.toBoardId, toPort: c.toPort };
  }

  // cables is written only when the layout has the array (it is optional).
  function serialize(layout) {
    var doc = {
      version: layout.version,
      walls: layout.walls.map(pickWall),
      boards: layout.boards.map(pickBoard)
    };
    if (Array.isArray(layout.cables)) doc.cables = layout.cables.map(pickCable);
    return JSON.stringify(doc);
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
    for (var k = 0; k < JOINT_KEYS.length; k++) {
      var j = JOINT_KEYS[k];
      if (Object.prototype.hasOwnProperty.call(w, j) && !isId(w[j])) return where + '.' + j + ' must be a non-empty string';
    }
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

  function checkCable(c, where, seen) {
    if (!isObject(c)) return where + ' must be an object';
    if (!isId(c.id)) return where + '.id must be a non-empty string';
    if (seen[c.id]) return 'duplicate cable id "' + c.id + '"';
    seen[c.id] = true;
    if (!isId(c.fromBoardId)) return where + '.fromBoardId must be a non-empty string';
    if (!isId(c.toBoardId)) return where + '.toBoardId must be a non-empty string';
    if (!Number.isInteger(c.fromPort)) return where + '.fromPort must be an integer';
    if (!Number.isInteger(c.toPort)) return where + '.toPort must be an integer';
    return null;
  }

  // Joints of the kept walls (walls are fresh objects, mutated in place):
  // a joint with fewer than 2 endpoints, with both ends of one wall, or with
  // endpoints more than JOINT_TOL apart is dropped (the fields are removed,
  // no error). A kept joint is made exact: every member goes to the first
  // member's point; if that would make a wall degenerate the joint is dropped.
  function normaliseJoints(walls, d) {
    var groups = Object.create(null);
    var order = [];
    walls.forEach(function (w) {
      [1, 2].forEach(function (end) {
        var id = w['j' + end];
        if (id === undefined) return;
        if (!groups[id]) { groups[id] = []; order.push(id); }
        groups[id].push({ w: w, end: end });
      });
    });
    order.forEach(function (id) {
      var ms = groups[id];
      var ok = ms.length >= 2;
      var seen = [];
      ms.forEach(function (m) {
        if (seen.indexOf(m.w) !== -1) ok = false;
        seen.push(m.w);
      });
      var p0 = endPoint(ms[0]);
      for (var i = 0; ok && i < ms.length; i++) {
        for (var k = i + 1; k < ms.length; k++) {
          var a = endPoint(ms[i]);
          var b = endPoint(ms[k]);
          if (Math.hypot(a.x - b.x, a.z - b.z) > JOINT_TOL + 1e-9) ok = false;
        }
      }
      if (ok) {
        ok = ms.every(function (m) {
          var t = Object.assign({}, m.w);
          t['x' + m.end] = p0.x;
          t['z' + m.end] = p0.z;
          return !d.isDegenerate(t);
        });
      }
      ms.forEach(function (m) {
        if (ok) {
          m.w['x' + m.end] = p0.x;
          m.w['z' + m.end] = p0.z;
        } else {
          delete m.w['j' + m.end];
        }
      });
    });
  }

  function endPoint(m) {
    return { x: m.w['x' + m.end], z: m.w['z' + m.end] };
  }

  function hasAnyJoint(walls) {
    return walls.some(function (w) { return w.j1 !== undefined || w.j2 !== undefined; });
  }

  // One-time migration of layouts saved before joints existed. Only when NO
  // wall has j1 / j2: for each stand, endpoints of its walls that lie within
  // JOINT_TOL of each other (transitively) form one cluster, which gets the
  // id 'j-<stand>-<n>' (n from 1 in wall order, skipping ids in use).
  // normaliseJoints then makes each cluster exact or drops it as a whole
  // (endpoints farther apart, both ends of one wall, a wall that would
  // become degenerate). Walls of different stands are never joined.
  // -> {layout, joints}: joints = number of joints created; with 0 the input
  // layout itself is returned. The input is never mutated.
  function migrateLegacyJoints(layout) {
    var none = { layout: layout, joints: 0 };
    if (!layout || !Array.isArray(layout.walls) || hasAnyJoint(layout.walls)) return none;
    var walls = layout.walls.map(function (w) { return Object.assign({}, w); });
    var ends = [];
    walls.forEach(function (w, k) { ends.push({ k: k, end: 1 }, { k: k, end: 2 }); });
    var parent = ends.map(function (e, i) { return i; });
    function root(i) {
      while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
      return i;
    }
    function pt(e) {
      return { x: walls[e.k]['x' + e.end], z: walls[e.k]['z' + e.end] };
    }
    for (var a = 0; a < ends.length; a++) {
      for (var b = a + 1; b < ends.length; b++) {
        var ea = ends[a];
        var eb = ends[b];
        if (ea.k === eb.k || walls[ea.k].standId !== walls[eb.k].standId) continue;
        var p = pt(ea);
        var q = pt(eb);
        if (Math.hypot(p.x - q.x, p.z - q.z) <= JOINT_TOL + 1e-9) parent[root(a)] = root(b);
      }
    }
    var size = Object.create(null);
    ends.forEach(function (e, i) { var r = root(i); size[r] = (size[r] || 0) + 1; });
    var idOf = Object.create(null);
    var used = Object.create(null);
    var next = Object.create(null);
    ends.forEach(function (e, i) {
      var r = root(i);
      if (size[r] < 2) return;
      if (!idOf[r]) {
        var sid = walls[e.k].standId;
        var n = next[sid] || 1;
        while (used['j-' + sid + '-' + n]) n++;
        idOf[r] = 'j-' + sid + '-' + n;
        used[idOf[r]] = true;
        next[sid] = n + 1;
      }
      walls[e.k]['j' + e.end] = idOf[r];
    });
    normaliseJoints(walls, deps());
    var kept = Object.create(null);
    walls.forEach(function (w) {
      if (w.j1 !== undefined) kept[w.j1] = true;
      if (w.j2 !== undefined) kept[w.j2] = true;
    });
    var count = Object.keys(kept).length;
    if (!count) return none;
    return { layout: Object.assign({}, layout, { walls: walls }), joints: count };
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
    var hasCables = doc.cables !== undefined;
    if (hasCables && !Array.isArray(doc.cables)) return fail('layout.cables must be an array');

    var err;
    var seen = Object.create(null);
    for (var i = 0; i < doc.walls.length; i++) {
      if ((err = checkWall(doc.walls[i], 'walls[' + i + ']', seen))) return fail(err);
    }
    seen = Object.create(null);
    for (var j = 0; j < doc.boards.length; j++) {
      if ((err = checkBoard(doc.boards[j], 'boards[' + j + ']', seen))) return fail(err);
    }
    if (hasCables) {
      seen = Object.create(null);
      for (var k = 0; k < doc.cables.length; k++) {
        if ((err = checkCable(doc.cables[k], 'cables[' + k + ']', seen))) return fail(err);
      }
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
    normaliseJoints(walls, d);
    var boards = doc.boards.map(function (raw) {
      var b = pickBoard(raw);
      var p = d.clampToHall({ x: b.x, z: b.z }, d.hall, 0);
      b.x = p.x; b.z = p.z;
      return b;
    });
    var out = { version: VERSION, walls: walls, boards: boards };
    if (hasCables) {
      if (typeof d.sanitizeCables !== 'function') return fail('power.js is not loaded: cannot read cables');
      out.cables = d.sanitizeCables(boards, doc.cables.map(pickCable));
    }
    return { ok: true, layout: out };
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
    migrateLegacyJoints: migrateLegacyJoints,
    saveLocal: saveLocal,
    loadLocal: loadLocal
  };

  if (typeof module !== 'undefined') module.exports = API; else window.EC = Object.assign(window.EC || {}, API);
})();
