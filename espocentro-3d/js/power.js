/*
 * Espocentro Padiglione A - power network ("Rete elettrica", "Cavi" tool).
 *
 * Main boards (kind 'main') are power sources: always powered. Stand boards
 * (kind 'stand') are sub-sources: powered only when a chain of cables leads
 * to them from a main board. One cable per connection (no separate
 * phase / neutral / earth wires), in a straight line between the boards.
 *
 * Ports are logical and auto-assigned, CONFIG.ports: a main board has 4
 * outputs and no input, a stand board 1 input and 3 outputs. A cable goes
 * from an output of board A to an input of board B; every output and every
 * input takes one cable; never from a board to itself; a main board is never
 * a target. Cable = {id, fromBoardId, fromPort, toBoardId, toPort} in the
 * optional layout.cables (see config.js); ports are 0-based indexes.
 *
 * Pure part (Node and browser; EC.powerCore in the browser):
 *   computePower(layout) -> {powered: [boardId], feeder: {boardId: mainId},
 *     liveCables: [cableId]}: one breadth-first search started from every
 *     main board at once (queued in layout order) along cables output ->
 *     input. Feeder rule: a stand board reachable from several main boards
 *     is fed by the one with the fewest hops (cables) to it; on equal hops,
 *     by the main board that comes first in layout order. A cable is live
 *     when its source is powered and its target exists and is not a main
 *     board. Cycles are safe (a loop of stand boards with no main board
 *     stays off). A main board feeds itself (feeder[m] = m). Ids are plain
 *     keys ('toString', '__proto__' work).
 *   cableLength(layout, cable) -> metres between the two board centres in
 *     plan (horizontal), rounded to 2 decimals; null when a board is missing.
 *   addCable(layout, fromBoardId, toBoardId, opts?) -> {ok:true, layout, id} |
 *     {ok:false, error}: first free output of the source, free input of the
 *     target (opts.fromPort / opts.toPort force them). Ids are 'c<n>', unique.
 *     Errors are Italian ('Quadro già alimentato da un altro cavo', 'Il quadro
 *     principale non ha ingressi', 'Nessuna uscita libera', ...). Loops of
 *     stand boards are allowed (they simply stay off).
 *   removeCable(layout, cableId) -> {ok:true, layout, id} | {ok:false, error}.
 *   removeBoardCables(layout, boardId) -> {ok:true, layout, removed:[ids]}:
 *     every cable to or from the board (the layout is returned as given when
 *     there is none). Called by the boards core delete path.
 *   sanitizeCables(boards, cables) -> the cables that obey the rules, in
 *     order (first one wins on a reused port); state.js drops the others on load.
 *   powerText(layout, boardId) -> 'Alimentato da <main id>' | 'Non alimentato'
 *     | 'Fonte (quadro principale)' for a main board | null (unknown board).
 *   cableText(layout, cable) -> 'main-1 → s1-b1: 12,40 m'.
 *   CABLE_Y: height of the cable tube centre (stands.js draws it there).
 *   POWER_COLORS: live cable bright yellow (emissive), dead cable dark
 *     red-brown, board LED green when powered / dark grey when not, and the
 *     neutral grey of the tool overlays (rubber band, selected cable halo).
 *   None of them mutates its input; edits return a new layout (boards and
 *   walls shared) and never leave it invalid.
 *
 * Browser part:
 *   EC.power.compute() -> computePower(EC.state.layout).
 *   EC.initCables(canvas, toolbar), after EC.initBoards (once only). Adds to
 *   EC.editor: addCable(fromBoardId, toBoardId) -> id | null (the error goes
 *   to the status line), removeCable(cableId) -> boolean, selectCable(id|null)
 *   -> boolean, isCablesActive(), setCablesActive(bool), armedCableSource()
 *   -> boardId | null, cancelCable() (drops a drag in progress and the armed
 *   source; files.js calls it on load and reset). Edits apply to
 *   EC.state.layout, then EC.rebuild() and EC.refreshWarnings() (when defined).
 *   EC.state.selection is {type:'cable', id} for a cable.
 *   UI: toolbar button [data-tool="cables"] "Cavi", shown only in top view;
 *   it excludes "Pareti" and "Quadretti" (each tool switches the others off).
 *   #cables-panel: "Elimina cavo" (#delete-cable), the status line
 *   #cable-status (textContent only; class 'info' for instructions, none for
 *   errors), #cable-list (one line per cable, cableText; a click selects it)
 *   and #power-list (every board with powerText). The lists are refilled by
 *   EC.refreshCables(), which EC.refreshWarnings() calls after every layout
 *   change (edit, load, reset). Turning the tool on shows the instruction in
 *   the status line (the .hint is hidden on phones). With the tool on, in
 *   top view: pointer down on a board, drag and release on another board
 *   creates a cable (first free output of the source -> input of the
 *   target); a grey rubber-band line follows the pointer; an invalid drop
 *   shows the Italian error, a drop on nothing or back on the source board
 *   an Italian hint. Tap-to-connect (touch and mouse): a tap / click on a
 *   board arms it as source (grey square around it, status 'Tocca il
 *   quadretto da alimentare'); a tap on another board creates the cable;
 *   a tap on the armed board again, a tap on empty floor or on a cable
 *   (released without moving, one finger), Esc, a tool or mode change, a load
 *   or a reset disarm it; a pan or a pinch (also when the second finger lands
 *   on a board) keeps it armed. Touch picks the nearest board within 18 px and starts
 *   a drag after 8 px (mouse: 6 px and 3 px), so a jittery tap is a tap. A
 *   click on a cable (screen distance to the line within a few pixels)
 *   selects it with a grey halo; Canc / Delete / Backspace (outside inputs)
 *   removes it, Esc cancels a drag or disarms. A press on empty floor
 *   deselects and pans as usual. Pointer events
 *   are taken in the window capture phase like the wall and board tools, so
 *   a cable drag never pans the view; keys are ignored while typing in an
 *   input and while dragging; a mode change cancels the drag. In top view
 *   the cable tubes are widened to a few pixels (scene.onBeforeRender) so
 *   they read from above; in the walk view they keep their 2 cm radius.
 *   The overlay lives in its own scene group 'cableOverlay'.
 *
 * Classic script with a UMD tail; load after config.js (dependencies are
 * resolved at call time).
 */
(function () {
  'use strict';

  var POWER_COLORS = {
    cableLive: 0xffd21a, // bright yellow...
    cableLiveEmissive: 0xd4aa00, // ...glowing: it carries current
    cableDead: 0x5c2a1a, // dark red-brown: no current
    ledOn: 0x2ee04a, // board LED lit green: powered
    ledOnEmissive: 0x22c03c,
    ledOff: 0x3a3a3a, // dark grey: not powered
    overlay: 0x262626 // rubber band and selected-cable halo: neutral grey
  };

  function deps() {
    if (typeof module !== 'undefined') {
      return { C: require('./config.js').CONFIG, formatMetres: require('./warnings.js').formatMetres };
    }
    var EC = window.EC;
    return { C: EC.CONFIG, formatMetres: EC.formatMetres };
  }

  var has = Object.prototype.hasOwnProperty;

  function boardsOf(layout) {
    return layout && Array.isArray(layout.boards) ? layout.boards : [];
  }
  function cablesOf(layout) {
    return layout && Array.isArray(layout.cables) ? layout.cables : [];
  }
  // Maps keyed by id have no prototype, so ids such as 'toString' or
  // '__proto__' are ordinary keys.
  function dict() {
    return Object.create(null);
  }
  // Own enumerable property on a plain object, even for '__proto__'.
  function put(obj, key, value) {
    Object.defineProperty(obj, key, { value: value, enumerable: true, writable: true, configurable: true });
  }
  function byId(boards) {
    var m = dict();
    boards.forEach(function (b) { if (!has.call(m, b.id)) m[b.id] = b; });
    return m;
  }
  function portsOf(board) {
    var P = deps().C.ports;
    return board.kind === 'main' ? P.main : P.stand;
  }
  function isPort(v) {
    return typeof v === 'number' && Number.isInteger(v);
  }

  function computePower(layout) {
    var boards = boardsOf(layout);
    var map = byId(boards);
    var out = dict();
    cablesOf(layout).forEach(function (c) {
      (has.call(out, c.fromBoardId) ? out[c.fromBoardId] : (out[c.fromBoardId] = [])).push(c);
    });
    var powered = [];
    var feeder = {};
    var live = [];
    var queue = [];
    boards.forEach(function (b) {
      if (b.kind !== 'main' || has.call(feeder, b.id)) return;
      put(feeder, b.id, b.id);
      powered.push(b.id);
      queue.push(b.id);
    });
    for (var i = 0; i < queue.length; i++) {
      var src = queue[i];
      (has.call(out, src) ? out[src] : []).forEach(function (c) {
        var t = has.call(map, c.toBoardId) ? map[c.toBoardId] : null;
        if (!t || t.kind === 'main') return; // no target, or not an input: carries nothing
        live.push(c.id);
        if (has.call(feeder, t.id)) return;
        put(feeder, t.id, feeder[src]);
        powered.push(t.id);
        queue.push(t.id);
      });
    }
    return { powered: powered, feeder: feeder, liveCables: live };
  }

  function cableLength(layout, cable) {
    var map = byId(boardsOf(layout));
    var a = cable && has.call(map, cable.fromBoardId) ? map[cable.fromBoardId] : null;
    var b = cable && has.call(map, cable.toBoardId) ? map[cable.toBoardId] : null;
    if (!a || !b) return null;
    return Math.round(Math.hypot(b.x - a.x, b.z - a.z) * 100) / 100;
  }

  // Ports already taken: {'<boardId>#<port>': true} for outputs and inputs.
  function usedPorts(cables) {
    var outs = dict();
    var ins = dict();
    cables.forEach(function (c) {
      outs[c.fromBoardId + '#' + c.fromPort] = true;
      ins[c.toBoardId + '#' + c.toPort] = true;
    });
    return { outs: outs, ins: ins };
  }

  function fail(error) {
    return { ok: false, error: error };
  }

  function newCableId(cables) {
    var taken = dict();
    var n = 0;
    cables.forEach(function (c) {
      taken[c.id] = true;
      var m = /^c(\d+)$/.exec(c.id);
      if (m) n = Math.max(n, parseInt(m[1], 10));
    });
    n++;
    while (taken['c' + n]) n++;
    return 'c' + n;
  }

  function addCable(layout, fromBoardId, toBoardId, opts) {
    if (!layout || !Array.isArray(layout.boards)) return fail('Pianta non valida');
    if (typeof fromBoardId !== 'string' || typeof toBoardId !== 'string') return fail('Quadro sconosciuto');
    var map = byId(layout.boards);
    var from = has.call(map, fromBoardId) ? map[fromBoardId] : null;
    var to = has.call(map, toBoardId) ? map[toBoardId] : null;
    if (!from) return fail('Quadro sconosciuto: ' + fromBoardId);
    if (!to) return fail('Quadro sconosciuto: ' + toBoardId);
    if (from.id === to.id) return fail('Non si può collegare un quadro con se stesso');
    if (to.kind === 'main') return fail('Il quadro principale non ha ingressi');
    var o = opts || {};
    var cables = cablesOf(layout);
    var used = usedPorts(cables);
    var pin = portsOf(to).inputs;
    var pout = portsOf(from).outputs;

    var toPort = -1;
    if (o.toPort !== undefined) {
      if (!isPort(o.toPort) || o.toPort < 0 || o.toPort >= pin) return fail('Ingresso non valido');
      if (used.ins[to.id + '#' + o.toPort]) return fail('Quadro già alimentato da un altro cavo');
      toPort = o.toPort;
    } else {
      for (var i = 0; i < pin && toPort < 0; i++) if (!used.ins[to.id + '#' + i]) toPort = i;
      if (toPort < 0) return fail('Quadro già alimentato da un altro cavo');
    }

    var fromPort = -1;
    if (o.fromPort !== undefined) {
      if (!isPort(o.fromPort) || o.fromPort < 0 || o.fromPort >= pout) return fail('Uscita non valida');
      if (used.outs[from.id + '#' + o.fromPort]) return fail('Uscita già occupata');
      fromPort = o.fromPort;
    } else {
      for (var k = 0; k < pout && fromPort < 0; k++) if (!used.outs[from.id + '#' + k]) fromPort = k;
      if (fromPort < 0) return fail('Nessuna uscita libera');
    }

    var c = { id: newCableId(cables), fromBoardId: from.id, fromPort: fromPort, toBoardId: to.id, toPort: toPort };
    return { ok: true, layout: Object.assign({}, layout, { cables: cables.concat([c]) }), id: c.id };
  }

  function removeCable(layout, cableId) {
    var cables = cablesOf(layout);
    for (var i = 0; i < cables.length; i++) {
      if (cables[i].id === cableId) {
        var next = cables.slice();
        next.splice(i, 1);
        return { ok: true, layout: Object.assign({}, layout, { cables: next }), id: cableId };
      }
    }
    return fail('Cavo sconosciuto');
  }

  function removeBoardCables(layout, boardId) {
    var cables = cablesOf(layout);
    var removed = [];
    var kept = cables.filter(function (c) {
      var hit = c.fromBoardId === boardId || c.toBoardId === boardId;
      if (hit) removed.push(c.id);
      return !hit;
    });
    if (!removed.length) return { ok: true, layout: layout, removed: removed };
    return { ok: true, layout: Object.assign({}, layout, { cables: kept }), removed: removed };
  }

  // The cables that obey every rule, in order; on a reused port (or id) the
  // first cable wins. Does not check the field types (state.js does).
  function sanitizeCables(boards, cables) {
    var map = byId(boards || []);
    var outs = dict();
    var ins = dict();
    var ids = dict();
    return (cables || []).filter(function (c) {
      var a = has.call(map, c.fromBoardId) ? map[c.fromBoardId] : null;
      var b = has.call(map, c.toBoardId) ? map[c.toBoardId] : null;
      if (!a || !b || a.id === b.id || b.kind === 'main' || ids[c.id]) return false;
      if (!isPort(c.fromPort) || c.fromPort < 0 || c.fromPort >= portsOf(a).outputs) return false;
      if (!isPort(c.toPort) || c.toPort < 0 || c.toPort >= portsOf(b).inputs) return false;
      var ko = a.id + '#' + c.fromPort;
      var ki = b.id + '#' + c.toPort;
      if (outs[ko] || ins[ki]) return false;
      outs[ko] = ins[ki] = ids[c.id] = true;
      return true;
    });
  }

  function powerText(layout, boardId) {
    var map = byId(boardsOf(layout));
    var b = has.call(map, boardId) ? map[boardId] : null;
    if (!b) return null;
    if (b.kind === 'main') return 'Fonte (quadro principale)';
    var f = computePower(layout).feeder;
    return has.call(f, boardId) ? 'Alimentato da ' + f[boardId] : 'Non alimentato';
  }

  function cableText(layout, cable) {
    var len = cableLength(layout, cable);
    return cable.fromBoardId + ' → ' + cable.toBoardId + ': ' + (len === null ? '-' : deps().formatMetres(len, 2) + ' m');
  }

  var CABLE_Y = 0.04; // cable tube centre: lying on the floor (stands.js draws it, the tool picks it)

  var core = {
    computePower: computePower, cableLength: cableLength, addCable: addCable, removeCable: removeCable,
    removeBoardCables: removeBoardCables, sanitizeCables: sanitizeCables, powerText: powerText, cableText: cableText
  };
  var API = Object.assign({ POWER_COLORS: POWER_COLORS, CABLE_Y: CABLE_Y }, core);

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser tool
  // ===========================================================================

  // Mouse / pen, then touch (a finger covers a 3 x 1.5 px board at phone fit zoom).
  var PICK_TOL_PX = 6; // board footprint growth for the fallback pick
  var TOUCH_PICK_TOL_PX = 18;
  var CABLE_PICK_PX = 8; // click distance to a cable line
  var DRAG_START_PX = 3; // movement before a press becomes a drag
  var TOUCH_DRAG_START_PX = 8;
  var SOURCE_PX = 8; // armed source highlight: board footprint grown by this
  var TOP_CABLE_PX = 3; // minimum drawn width of a cable in the top view
  var RUBBER_PX = 3; // rubber band width
  var HALO_PX = 11; // selected cable halo width

  function initCables(canvas, toolbar) {
    var EC = window.EC;
    var editor = EC.editor || (EC.editor = {});
    if (editor.addCable) return editor; // once only: never register the listeners twice
    var THREE = window.THREE;
    var api = EC.api;

    var active = false;
    var drag = null; // {pointerId, touch, fromId, sx, sy, moved, cur:{x,z}}
    // A press off the boards (floor or cable): {pointerId, touch, sx, sy,
    // moved, multi}. Only an unmoved single-finger release disarms.
    var press = null;
    var armed = null; // board id armed by a tap (tap-to-connect), or null

    // ---- UI -------------------------------------------------------------
    var btnTool = toolbar && toolbar.querySelector('[data-tool="cables"]');
    var panel = document.getElementById('cables-panel');
    var btnDel = document.getElementById('delete-cable');
    var status = document.getElementById('cable-status');
    var cableList = document.getElementById('cable-list');
    var powerList = document.getElementById('power-list');
    var INSTRUCTION = 'Trascina da un quadro a un altro, oppure tocca un quadro e poi quello da alimentare. Tocca un cavo per selezionarlo';

    function inTop() {
      return EC.mode === 'top';
    }
    function render() {
      if (typeof api.render === 'function') api.render();
    }
    // Errors in the status colour; instructions (info) in neutral white.
    function say(text, info) {
      if (!status) return;
      status.textContent = text || '';
      status.classList.toggle('info', !!info);
    }
    function findBoard(id) {
      var bs = EC.state.layout.boards;
      for (var i = 0; i < bs.length; i++) if (bs[i].id === id) return bs[i];
      return null;
    }
    function selectedCable() {
      var sel = EC.state && EC.state.selection;
      if (!sel || sel.type !== 'cable') return null;
      var cs = cablesOf(EC.state.layout);
      for (var i = 0; i < cs.length; i++) if (cs[i].id === sel.id) return cs[i];
      return null;
    }
    function fillLists() {
      var layout = EC.state.layout;
      var sel = selectedCable();
      if (cableList) {
        while (cableList.firstChild) cableList.removeChild(cableList.firstChild);
        cablesOf(layout).forEach(function (c) {
          var li = document.createElement('li');
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = cableText(layout, c);
          btn.setAttribute('data-cable-id', c.id);
          btn.setAttribute('aria-pressed', sel && sel.id === c.id ? 'true' : 'false');
          li.appendChild(btn);
          cableList.appendChild(li);
        });
      }
      if (powerList) {
        while (powerList.firstChild) powerList.removeChild(powerList.firstChild);
        var feeder = computePower(layout).feeder;
        layout.boards.forEach(function (b) {
          var li = document.createElement('li');
          li.textContent = b.id + ': ' + powerText(layout, b.id);
          li.className = has.call(feeder, b.id) ? 'on' : 'off'; // main boards feed themselves
          powerList.appendChild(li);
        });
      }
    }
    function syncUi() {
      if (btnTool) {
        btnTool.hidden = !inTop();
        btnTool.classList.toggle('active', active);
        btnTool.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (panel) panel.hidden = !(active && inTop());
      if (btnDel) btnDel.disabled = !selectedCable();
      fillLists();
    }

    // ---- overlay: rubber band + selected cable halo (neutral grey) --------
    var overlay = new THREE.Group();
    overlay.name = 'cableOverlay';
    overlay.userData.kind = 'cableOverlay';
    var unit = new THREE.BoxGeometry(1, 1, 1);
    var rubber = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({ color: POWER_COLORS.overlay, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }));
    rubber.name = 'cableRubber';
    rubber.userData.kind = 'cableOverlay';
    rubber.renderOrder = 10;
    rubber.visible = false;
    // Under the cable (depth tested): a dark band around the yellow line.
    var halo = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({ color: POWER_COLORS.overlay, transparent: true, opacity: 0.7, depthWrite: false }));
    halo.name = 'cableHighlight';
    halo.userData.kind = 'cableOverlay';
    halo.renderOrder = 4;
    halo.visible = false;
    // Armed source (tap-to-connect): a grey square under the board.
    var source = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({ color: POWER_COLORS.overlay, transparent: true, opacity: 0.8, depthWrite: false }));
    source.name = 'cableSource';
    source.userData.kind = 'cableOverlay';
    source.renderOrder = 4;
    source.visible = false;
    overlay.add(rubber, halo, source);
    api.scene.add(overlay);

    function pxPerM(cam) {
      cam = cam || EC.getActiveCamera();
      var w = canvas.clientWidth || window.innerWidth;
      return cam && cam.isOrthographicCamera ? w * cam.zoom / (cam.right - cam.left) : 0;
    }
    // A flat bar from a to b at height y, widthPx wide on screen.
    function bar(mesh, a, b, y, widthPx, ppm) {
      var dx = b.x - a.x;
      var dz = b.z - a.z;
      mesh.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
      mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
      mesh.scale.set(Math.max(Math.hypot(dx, dz), 1e-3), 0.01, widthPx / ppm);
    }

    var prevBefore = api.scene.onBeforeRender;
    api.scene.onBeforeRender = function (renderer, scene, camera) {
      if (typeof prevBefore === 'function') prevBefore.apply(this, arguments);
      var ppm = camera && camera.isOrthographicCamera ? pxPerM(camera) : 0;
      // Cable tubes: a few pixels wide from above, 2 cm radius in the walk view.
      var group = api.root.cables || api.root.boards;
      group.children.forEach(function (o) {
        if (o.userData.kind !== 'cable' || !o.geometry || !o.geometry.parameters) return;
        var r = o.geometry.parameters.radiusTop;
        var k = ppm > 0 ? Math.max(1, TOP_CABLE_PX / ppm / (2 * r)) : 1;
        o.scale.set(k, 1, k);
      });
      group.updateMatrixWorld(true);
      var show = active && inTop() && ppm > 0;
      overlay.visible = show;
      rubber.visible = false;
      halo.visible = false;
      source.visible = false;
      if (!show) return;
      var arm = armed && findBoard(armed);
      if (arm) {
        var grow = 2 * SOURCE_PX / ppm;
        source.position.set(arm.x, 0.02, arm.z);
        source.rotation.set(0, arm.rot, 0);
        source.scale.set(arm.w + grow, 0.01, arm.d + grow);
        source.visible = true;
      }
      if (drag && drag.moved && drag.cur) {
        var from = findBoard(drag.fromId);
        if (from) {
          bar(rubber, from, drag.cur, 0.12, RUBBER_PX, ppm);
          rubber.visible = true;
        }
      }
      var c = selectedCable();
      var a = c && findBoard(c.fromBoardId);
      var b = c && findBoard(c.toBoardId);
      if (a && b) {
        bar(halo, a, b, 0.015, HALO_PX, ppm);
        halo.visible = true;
      }
      overlay.updateMatrixWorld(true);
    };

    // ---- edits ----------------------------------------------------------
    function commit(layout) {
      say(''); // callers that report something do it after the commit
      EC.state.layout = layout;
      EC.rebuild();
      if (typeof EC.refreshWarnings === 'function') EC.refreshWarnings(); // also autosaves
      syncUi();
      return true;
    }
    function selectCable(id) {
      if (id !== null && id !== undefined) {
        var ok = cablesOf(EC.state.layout).some(function (c) { return c.id === id; });
        if (!ok) return false;
        EC.state.selection = { type: 'cable', id: id };
      } else if (EC.state.selection && EC.state.selection.type === 'cable') {
        EC.state.selection = null;
      }
      syncUi();
      render();
      return true;
    }
    function setActive(on) {
      active = !!on;
      if (active) { // the three top-view tools exclude each other
        if (editor.isActive && editor.isActive()) editor.setActive(false);
        if (editor.isBoardsActive && editor.isBoardsActive()) editor.setBoardsActive(false);
      } else {
        cancelCable();
        say('');
        if (EC.state.selection && EC.state.selection.type === 'cable') EC.state.selection = null;
      }
      syncUi();
      if (active) say(INSTRUCTION, true);
      render();
      return active;
    }
    function arm(id) {
      armed = id;
      say(id ? 'Tocca il quadretto da alimentare' : '', !!id);
      render();
    }
    // Drops a drag in progress and the armed source (mode change, load, reset).
    function cancelCable() {
      cancelDrag();
      if (armed) arm(null);
    }

    Object.assign(editor, {
      addCable: function (fromBoardId, toBoardId) {
        var res = addCable(EC.state.layout, fromBoardId, toBoardId);
        if (!res.ok) {
          say(res.error);
          return null;
        }
        commit(res.layout);
        return res.id;
      },
      removeCable: function (cableId) {
        var res = removeCable(EC.state.layout, cableId);
        if (!res.ok) return false;
        var sel = EC.state.selection;
        if (sel && sel.type === 'cable' && sel.id === cableId) EC.state.selection = null;
        return commit(res.layout);
      },
      selectCable: selectCable,
      isCablesActive: function () { return active; },
      setCablesActive: setActive,
      armedCableSource: function () { return armed; },
      cancelCable: cancelCable
    });
    // Called by EC.refreshWarnings after every layout change (edit, load, reset).
    EC.refreshCables = function () {
      if (armed && !findBoard(armed)) arm(null); // its board is gone
      if (panel && !panel.hidden) fillLists();
      if (btnDel) btnDel.disabled = !selectedCable();
    };

    // ---- picking --------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    function ndc(clientX, clientY) {
      var r = canvas.getBoundingClientRect();
      return new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    }
    function worldAt(clientX, clientY) {
      raycaster.setFromCamera(ndc(clientX, clientY), EC.getActiveCamera());
      var hit = raycaster.ray.intersectPlane(floor, new THREE.Vector3());
      return hit ? { x: hit.x, z: hit.z } : null;
    }
    function toClient(x, y, z, cam) {
      var v = new THREE.Vector3(x, y, z).project(cam);
      var r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    }
    // Same rules as the Quadretti tool: raycast of the board boxes, then the
    // footprint grown by a few pixels (small boards seen from far above).
    function pickBoard(clientX, clientY, tolPx) {
      var cam = EC.getActiveCamera();
      var meshes = [];
      api.root.boards.traverse(function (o) { if (o.isMesh && o.userData.kind === 'board') meshes.push(o); });
      raycaster.setFromCamera(ndc(clientX, clientY), cam);
      var hits = raycaster.intersectObjects(meshes, false);
      if (hits.length) return hits[0].object.userData.boardId;
      var p = worldAt(clientX, clientY);
      var ppm = pxPerM(cam);
      if (!p || !ppm) return null;
      var tol = (tolPx || PICK_TOL_PX) / ppm;
      var best = null;
      EC.state.layout.boards.forEach(function (b) {
        var dx = p.x - b.x;
        var dz = p.z - b.z;
        var cos = Math.cos(b.rot);
        var sin = Math.sin(b.rot);
        var lx = dx * cos - dz * sin;
        var lz = dx * sin + dz * cos;
        if (Math.abs(lx) <= b.w / 2 + tol && Math.abs(lz) <= b.d / 2 + tol) {
          var d = Math.hypot(dx, dz);
          if (!best || d < best.d) best = { d: d, id: b.id };
        }
      });
      return best && best.id;
    }
    // Nearest cable whose line (on screen) is within CABLE_PICK_PX.
    function pickCable(clientX, clientY) {
      var cam = EC.getActiveCamera();
      var best = null;
      cablesOf(EC.state.layout).forEach(function (c) {
        var a = findBoard(c.fromBoardId);
        var b = findBoard(c.toBoardId);
        if (!a || !b) return;
        var pa = toClient(a.x, CABLE_Y, a.z, cam);
        var pb = toClient(b.x, CABLE_Y, b.z, cam);
        var vx = pb.x - pa.x;
        var vy = pb.y - pa.y;
        var l2 = vx * vx + vy * vy;
        var t = l2 > 0 ? Math.max(0, Math.min(1, ((clientX - pa.x) * vx + (clientY - pa.y) * vy) / l2)) : 0;
        var d = Math.hypot(clientX - (pa.x + t * vx), clientY - (pa.y + t * vy));
        if (d <= CABLE_PICK_PX && (!best || d < best.d)) best = { d: d, id: c.id };
      });
      return best && best.id;
    }

    // ---- pointer input (window capture: runs before walk.js) ------------
    function cancelDrag() {
      if (drag) {
        try { canvas.releasePointerCapture(drag.pointerId); } catch (err) { /* not captured */ }
        canvas.style.cursor = 'grab';
      }
      drag = null;
    }
    function swallow(e) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    }

    window.addEventListener('pointerdown', function (e) {
      if (e.target !== canvas || !active || !inTop()) return;
      if (drag) { swallow(e); return; } // a second finger during a cable drag: ignore
      // A second finger while one is down off the boards: a pinch, left to
      // walk.js (no cable drag from a board under it, no disarm).
      // A primary pointer (mouse, first finger) means the old press is over
      // even if its release was never seen.
      if (press && (e.isPrimary || e.pointerId === press.pointerId)) press = null;
      if (press) { press.multi = true; return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var touch = e.pointerType === 'touch';
      var id = pickBoard(e.clientX, e.clientY, touch ? TOUCH_PICK_TOL_PX : PICK_TOL_PX);
      if (id) { // a drag or a tap from this board (main boards too: the lock is about moving)
        drag = { pointerId: e.pointerId, touch: touch, fromId: id, sx: e.clientX, sy: e.clientY, moved: false, cur: null };
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
        canvas.style.cursor = 'crosshair';
        swallow(e);
        return;
      }
      // Off the boards: the armed source stays armed through a pan or a
      // pinch; only a real tap (released unmoved, see pressEnd) disarms it.
      press = { pointerId: e.pointerId, touch: touch, sx: e.clientX, sy: e.clientY, moved: false, multi: false };
      var cid = pickCable(e.clientX, e.clientY);
      if (cid) {
        selectCable(cid);
        swallow(e); // a click on a cable never pans
        return;
      }
      if (selectedCable()) selectCable(null); // empty floor: deselect, let walk.js pan
    }, true);

    window.addEventListener('pointermove', function (e) {
      if (press && e.pointerId === press.pointerId && !press.moved &&
        Math.hypot(e.clientX - press.sx, e.clientY - press.sy) >= (press.touch ? TOUCH_DRAG_START_PX : DRAG_START_PX)) press.moved = true;
      if (!drag) {
        if (e.target === canvas && active && inTop() && e.buttons === 0) {
          canvas.style.cursor = pickBoard(e.clientX, e.clientY) ? 'crosshair' : pickCable(e.clientX, e.clientY) ? 'pointer' : 'grab';
        }
        return;
      }
      if (e.pointerId !== drag.pointerId) { if (e.target === canvas) swallow(e); return; }
      swallow(e);
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < (drag.touch ? TOUCH_DRAG_START_PX : DRAG_START_PX)) return;
      drag.moved = true;
      var p = worldAt(e.clientX, e.clientY);
      if (p) drag.cur = p;
      render();
    }, true);

    function pointerEnd(e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      var d = drag;
      cancelDrag();
      e.stopPropagation();
      if (e.type === 'pointerup' && d.moved) { // drag and drop
        if (armed) arm(null);
        var target = pickBoard(e.clientX, e.clientY, d.touch ? TOUCH_PICK_TOL_PX : PICK_TOL_PX);
        if (!target) say('Rilascia il cavo su un quadretto');
        else if (target === d.fromId) say('Rilascia il cavo su un altro quadretto (o tocca un quadro e poi l\'altro)');
        else editor.addCable(d.fromId, target); // errors go to the status line
      } else if (e.type === 'pointerup') { // a tap / click on a board: tap-to-connect
        if (!armed) arm(d.fromId);
        else if (armed === d.fromId) arm(null);
        else {
          var fromId = armed;
          arm(null);
          editor.addCable(fromId, d.fromId); // success clears the status, an error stays in it
        }
      }
      render();
    }
    window.addEventListener('pointerup', pointerEnd, true);
    window.addEventListener('pointercancel', pointerEnd, true);
    // End of a press off the boards: an unmoved single-finger tap on the floor
    // or on a cable disarms the armed source; a pan, a pinch or a cancel not.
    function pressEnd(e) {
      if (!press || e.pointerId !== press.pointerId) return;
      var p = press;
      press = null;
      if (e.type !== 'pointerup' || p.moved || p.multi || !armed || !active || !inTop()) return;
      if (pickBoard(e.clientX, e.clientY, p.touch ? TOUCH_PICK_TOL_PX : PICK_TOL_PX)) return;
      arm(null);
    }
    window.addEventListener('pointerup', pressEnd, true);
    window.addEventListener('pointercancel', pressEnd, true);

    // ---- keyboard -------------------------------------------------------
    function typing(t) {
      if (!t) return false;
      if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
      return t.tagName === 'INPUT' && ['checkbox', 'radio', 'button', 'submit'].indexOf(t.type) === -1;
    }
    document.addEventListener('keydown', function (e) {
      if (!active || !inTop() || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && (drag || armed)) {
        cancelCable();
        render();
        e.preventDefault();
        return;
      }
      var c = selectedCable();
      var isDel = e.code === 'Delete' || e.key === 'Delete' || e.key === 'Backspace';
      if (!c || !isDel) return;
      e.preventDefault();
      if (drag) return; // Canc mid-drag would fight the drag: ignore it
      editor.removeCable(c.id);
    });

    // ---- buttons --------------------------------------------------------
    if (btnTool) btnTool.addEventListener('click', function () { setActive(!active); });
    if (btnDel) btnDel.addEventListener('click', function () {
      var c = selectedCable();
      if (c) editor.removeCable(c.id);
    });
    if (cableList) cableList.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-cable-id]') : null;
      if (t) selectCable(t.getAttribute('data-cable-id'));
    });

    window.addEventListener('ec:modechange', function () {
      press = null;
      cancelCable();
      syncUi();
    });

    syncUi();
    return editor;
  }

  API.initCables = initCables;
  window.EC = Object.assign(window.EC || {}, {
    powerCore: core,
    POWER_COLORS: POWER_COLORS,
    CABLE_Y: CABLE_Y,
    initCables: initCables,
    power: { compute: function () { return computePower(window.EC.state.layout); } }
  });
})();
