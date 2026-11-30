/*
 * Espocentro Padiglione A - electrical boards ("Quadretti" tool, top view).
 *
 * Pure part (Node and browser), EC.boardCore:
 *   add(layout, standId, x, z, opts)       a stand board (kind 'stand',
 *                                          CONFIG.boardSize, rot 0) of stand
 *                                          standId centred on (x, z); its id
 *                                          '<standId>-b<n>' is unique among
 *                                          all boards. The point does not have
 *                                          to lie inside the stand.
 *   move(layout, id, x, z, opts)           put the board centre on (x, z).
 *   rotate(layout, id, opts)               turn the board by +90 degrees
 *                                          (rot stays in [0, 2pi); quarter
 *                                          turns stay exact multiples of pi/2).
 *   remove(layout, id, opts)               delete one board and its cables
 *                                          (power.js removeBoardCables).
 *   setSize(layout, id, w, d, h, opts)     w, d, h must be finite numbers > 0.
 *   Each returns {layout, boardId} with a NEW layout (the input is never
 *   mutated; walls are shared), or null when rejected: unknown id, bad
 *   arguments, a main board while it is locked, or a footprint that cannot fit
 *   in the hall. The whole footprint is kept in the hall: the centre is
 *   clamped per axis by the rotated half-extents (ex = |w/2 cos r| +
 *   |d/2 sin r|, ez = |w/2 sin r| + |d/2 cos r|; x in [ex, L - ex], z in
 *   [ez, W - ez]). add and move snap the centre first (with snapOn); rotate
 *   and setSize re-clamp the current centre. state.js keeps its looser
 *   centre-only clamp, which every position produced here satisfies.
 *   opts = {snapOn (default true), step (default CONFIG.snap), hall (default
 *   CONFIG.hall), unlockMain (default false)}.
 *   isLocked(board, opts): a main board while opts.unlockMain is not true.
 *   boardsOf(layout, standId): the boards of one stand (main boards belong to
 *   no stand).
 *   distances(board, walls, hall) = boardDistances (geometry.js): gaps from
 *   the board footprint (edge), not its centre.
 *   standBoxes(layout) -> {standId: {x0, x1, z0, z1}} (wall bounding boxes);
 *   standAt(layout, {x, z}) -> the stand whose box contains the point (the
 *   smallest when several do) | null.
 *   reassignStand(layout, id) -> {layout, boardId} with the board's standId
 *   set to standAt(its centre) when that is another stand; null when nothing
 *   changes (unknown id, main board: standId stays null, centre in no stand,
 *   same stand). The browser tool calls it when a board drag ends.
 *   labelText({wall, hallEdge}) -> "Parete: 4,70 m · Bordo: 2,00 m"
 *   (formatMetres(v, 2), decimal comma; "Parete: -" when there is no wall).
 *
 * Browser part, EC.initBoards(canvas, toolbar), after EC.initEditor (once
 * only). Adds to EC.editor:
 *   addBoard(standId, x, z) -> id | null; moveBoard(id, x, z),
 *   rotateBoard(id), deleteBoard(id), setBoardSize(id, w, d, h) -> boolean.
 *   They apply the core edit to EC.state.layout (EC.state.snapOn, current
 *   unlock state), then EC.rebuild() and EC.refreshWarnings() (when defined,
 *   it also autosaves); false / null leaves the layout as it was.
 *   Also selectBoard(id|null) -> boolean, isBoardsActive(),
 *   setBoardsActive(bool), setMainUnlocked(bool), isMainUnlocked(),
 *   boardLabelText() -> the label text of the selected board | null.
 *   Moving, rotating, resizing or re-assigning a board keeps its cables
 *   (cable ends follow the board centres).
 *   EC.state.selection is {type:'board', id} for a board.
 *   UI: toolbar button [data-tool="boards"] "Quadretti" next to "Pareti",
 *   shown only in top view; it excludes "Pareti" and "Cavi" (power.js). #boards-panel:
 *   "Aggiungi quadretto" (#add-board: adds to the selected stand, or 's1'
 *   with the status "Nessuno stand selezionato: aggiunto a s1", inside the
 *   stand footprint), rotate / delete buttons, the checkbox
 *   "Sblocca quadri principali" (#unlock-main), a "Snap" checkbox
 *   (#board-snap-toggle) kept in sync with #snap-toggle and EC.state.snapOn,
 *   #board-power: the power state of the selected board (power.js powerText:
 *   "Alimentato da main-1" / "Non alimentato"), numeric w/d/h inputs
 *   (#board-w/d/h: a value that is not a finite number > 0 is rejected and
 *   the inputs go back to the board's values) and #board-list, the boards of
 *   the selected stand (the stand of the selected board, or the stand last
 *   clicked inside its footprint). With the tool on, in top view: a click
 *   picks a board (raycast of root.boards, falling back to the footprint
 *   grown by a few pixels), dragging a stand board (or an unlocked main
 *   board) moves it on the floor; R turns it 90 degrees, Canc/Delete deletes
 *   it (both ignored mid-drag and while typing in an input). A press on empty
 *   floor pans as usual. Pointer events are taken in the window capture
 *   phase like the wall editor, so a board drag never pans the view.
 *   #board-label floats just above the top edge of the selected board (while selected and
 *   while dragged) with labelText(distances(...)), set via textContent and
 *   placed from the board centre projected with the camera being rendered
 *   (scene.onBeforeRender, chained); hidden outside top view or with no
 *   board selected. The selection highlight lives in its own scene group,
 *   never in root.boards.
 *
 * Classic script with a UMD tail; load after editor.js.
 */
(function () {
  'use strict';

  var QUARTER = Math.PI / 2;
  var TURN = Math.PI * 2;

  function deps() {
    if (typeof module !== 'undefined') {
      var g = require('./geometry.js');
      return { C: require('./config.js').CONFIG, snap: g.snap, clampToHall: g.clampToHall, boardDistances: g.boardDistances, formatMetres: require('./warnings.js').formatMetres, power: require('./power.js') };
    }
    var EC = window.EC; // formatMetres comes from warnings.js, loaded later but read at call time
    return { C: EC.CONFIG, snap: EC.snap, clampToHall: EC.clampToHall, boardDistances: EC.boardDistances, formatMetres: EC.formatMetres, power: EC.powerCore };
  }

  function fin() {
    for (var i = 0; i < arguments.length; i++) if (typeof arguments[i] !== 'number' || !Number.isFinite(arguments[i])) return false;
    return true;
  }

  // Strip float drift (1.2000000000000002) and -0.
  function clean(v) {
    return parseFloat(v.toFixed(9)) + 0;
  }

  function ctx(opts) {
    var d = deps();
    var o = opts || {};
    var snapOn = o.snapOn !== false;
    var step = o.step || d.C.snap;
    var hall = o.hall || d.C.hall;
    return {
      d: d,
      hall: hall,
      unlockMain: o.unlockMain === true,
      // Centre of board b (its w, d, rot) placed at (x, z): optionally snapped,
      // then clamped per axis by the rotated half-extents so the whole
      // footprint stays in the hall. null when the footprint cannot fit.
      place: function (b, x, z, snapIt) {
        var e = halfExtents(b);
        if (2 * e.x > hall.length + 1e-9 || 2 * e.z > hall.width + 1e-9) return null;
        var px = snapIt ? d.snap(x, step, snapOn) : x;
        var pz = snapIt ? d.snap(z, step, snapOn) : z;
        return {
          x: clean(clamp(px, e.x, Math.max(e.x, hall.length - e.x))),
          z: clean(clamp(pz, e.z, Math.max(e.z, hall.width - e.z)))
        };
      }
    };
  }

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }

  // Half-extents along X and Z of the footprint of board b turned by b.rot.
  function halfExtents(b) {
    var c = Math.abs(Math.cos(b.rot));
    var s = Math.abs(Math.sin(b.rot));
    return { x: clean(b.w / 2 * c + b.d / 2 * s), z: clean(b.w / 2 * s + b.d / 2 * c) };
  }

  // withBoard for b re-clamped at its own centre (no snap), or null if it cannot fit.
  function placed(layout, i, b, c) {
    var p = c.place(b, b.x, b.z, false);
    return p ? withBoard(layout, i, Object.assign(b, { x: p.x, z: p.z })) : null;
  }

  function hasBoards(layout) {
    return !!layout && Array.isArray(layout.boards);
  }

  function indexOf(layout, id) {
    if (!hasBoards(layout)) return -1;
    for (var i = 0; i < layout.boards.length; i++) if (layout.boards[i].id === id) return i;
    return -1;
  }

  function isLocked(board, opts) {
    return !!board && board.kind === 'main' && !(opts && opts.unlockMain === true);
  }

  // Index of an editable board, or -1 (unknown id or locked main board).
  function editable(layout, id, c) {
    var i = indexOf(layout, id);
    if (i < 0 || isLocked(layout.boards[i], { unlockMain: c.unlockMain })) return -1;
    return i;
  }

  function withBoard(layout, i, b) {
    var boards = layout.boards.slice();
    boards[i] = b;
    return { layout: Object.assign({}, layout, { boards: boards }), boardId: b.id };
  }

  function add(layout, standId, x, z, opts) {
    if (!hasBoards(layout) || typeof standId !== 'string' || !standId || !fin(x, z)) return null;
    var c = ctx(opts);
    var S = c.d.C.boardSize;
    var taken = {};
    var n = 0;
    var prefix = standId + '-b';
    layout.boards.forEach(function (b) {
      taken[b.id] = true;
      if (typeof b.id === 'string' && b.id.indexOf(prefix) === 0 && /^\d+$/.test(b.id.slice(prefix.length))) {
        n = Math.max(n, parseInt(b.id.slice(prefix.length), 10));
      }
    });
    n++;
    while (taken[prefix + n]) n++;
    var b = { id: prefix + n, standId: standId, kind: 'stand', x: x, z: z, rot: 0, w: S.w, d: S.d, h: S.h };
    var p = c.place(b, x, z, true);
    if (!p) return null;
    b.x = p.x;
    b.z = p.z;
    return { layout: Object.assign({}, layout, { boards: layout.boards.concat([b]) }), boardId: b.id };
  }

  function move(layout, id, x, z, opts) {
    if (!fin(x, z)) return null;
    var c = ctx(opts);
    var i = editable(layout, id, c);
    if (i < 0) return null;
    var p = c.place(layout.boards[i], x, z, true);
    if (!p) return null;
    return withBoard(layout, i, Object.assign({}, layout.boards[i], { x: p.x, z: p.z }));
  }

  function rotate(layout, id, opts) {
    var c = ctx(opts);
    var i = editable(layout, id, c);
    if (i < 0) return null;
    var rot = layout.boards[i].rot;
    var k = Math.round(rot / QUARTER);
    var next = Math.abs(rot - k * QUARTER) < 1e-9
      ? (((k + 1) % 4) + 4) % 4 * QUARTER
      : (((rot + QUARTER) % TURN) + TURN) % TURN;
    return placed(layout, i, Object.assign({}, layout.boards[i], { rot: next }), c);
  }

  // Its cables go with it (power.js removeBoardCables): boards fed through
  // it switch off.
  function remove(layout, id, opts) {
    var c = ctx(opts);
    var i = editable(layout, id, c);
    if (i < 0) return null;
    var boards = layout.boards.slice();
    boards.splice(i, 1);
    var next = Object.assign({}, layout, { boards: boards });
    if (Array.isArray(layout.cables)) {
      next = c.d.power ? c.d.power.removeBoardCables(next, id).layout
        : Object.assign(next, { cables: layout.cables.filter(function (k) { return k.fromBoardId !== id && k.toBoardId !== id; }) });
    }
    return { layout: next, boardId: id };
  }

  function setSize(layout, id, w, d, h, opts) {
    if (!fin(w, d, h) || !(w > 0 && d > 0 && h > 0)) return null;
    var c = ctx(opts);
    var i = editable(layout, id, c);
    if (i < 0) return null;
    return placed(layout, i, Object.assign({}, layout.boards[i], { w: w, d: d, h: h }), c);
  }

  function boardsOf(layout, standId) {
    if (!hasBoards(layout) || typeof standId !== 'string') return [];
    return layout.boards.filter(function (b) { return b.standId === standId; });
  }

  // Bounding box of each stand's walls: {standId: {x0, x1, z0, z1}}.
  function standBoxes(layout) {
    var boxes = {};
    ((layout && layout.walls) || []).forEach(function (w) {
      var s = boxes[w.standId] || (boxes[w.standId] = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
      s.x0 = Math.min(s.x0, w.x1, w.x2);
      s.x1 = Math.max(s.x1, w.x1, w.x2);
      s.z0 = Math.min(s.z0, w.z1, w.z2);
      s.z1 = Math.max(s.z1, w.z1, w.z2);
    });
    return boxes;
  }

  // The stand whose bounding box contains p (the smallest one when nested), or null.
  function standAt(layout, p) {
    var boxes = standBoxes(layout);
    var best = null;
    Object.keys(boxes).forEach(function (id) {
      var s = boxes[id];
      if (p.x < s.x0 || p.x > s.x1 || p.z < s.z0 || p.z > s.z1) return;
      var area = (s.x1 - s.x0) * (s.z1 - s.z0);
      if (!best || area < best.area) best = { id: id, area: area };
    });
    return best ? best.id : null;
  }

  // After a drop: a stand board whose centre lies inside another stand's box
  // joins that stand. null when nothing changes (unknown id, main board,
  // centre in no stand, or already in that stand).
  function reassignStand(layout, id) {
    var i = indexOf(layout, id);
    if (i < 0) return null;
    var b = layout.boards[i];
    if (b.kind === 'main') return null;
    var sid = standAt(layout, { x: b.x, z: b.z });
    if (!sid || sid === b.standId) return null;
    return withBoard(layout, i, Object.assign({}, b, { standId: sid }));
  }

  function distances(board, walls, hall) {
    var d = deps();
    return d.boardDistances(board, walls, hall || d.C.hall);
  }

  function metres(v) {
    return typeof v === 'number' && Number.isFinite(v) ? deps().formatMetres(v, 2) + ' m' : '-';
  }

  function labelText(dist) {
    return 'Parete: ' + metres(dist && dist.wall) + ' · Bordo: ' + metres(dist && dist.hallEdge);
  }

  var core = {
    add: add, move: move, rotate: rotate, remove: remove, setSize: setSize,
    isLocked: isLocked, boardsOf: boardsOf, distances: distances, labelText: labelText,
    standBoxes: standBoxes, standAt: standAt, reassignStand: reassignStand
  };
  // Selection highlight of a board: stays a colour (only boards are coloured).
  var HIGHLIGHT_COLORS = { selected: 0x18d2ec, locked: 0xe0303a }; // cyan / red

  var API = { boardCore: core, HIGHLIGHT_COLORS: HIGHLIGHT_COLORS };

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser tool
  // ===========================================================================

  var PICK_TOL_PX = 6; // footprint growth for the fallback pick
  var DRAG_START_PX = 3; // movement before a press becomes a drag
  var LABEL_GAP_PX = 10; // label bottom above the board's top edge
  var HIGHLIGHT_PX = 5; // highlight margin around the board footprint
  var ADD_OFFSETS_X = [0, -0.9, 0.9]; // "Aggiungi quadretto" spread inside a stand
  var ADD_OFFSETS_Z = [0, 1.2, -1.2, 2.4, -2.4];

  function initBoards(canvas, toolbar) {
    var EC = window.EC;
    var editor = EC.editor || (EC.editor = {});
    if (editor.addBoard) return editor; // once only: never register the listeners twice
    var THREE = window.THREE;
    var api = EC.api;
    var C = EC.CONFIG;

    var active = false;
    var unlockMain = false;
    var currentStandId = null; // stand last clicked inside its footprint
    var drag = null; // {pointerId, id, startLayout, start:{x,z}, board, sx, sy, moved}

    // ---- UI -------------------------------------------------------------
    var btnTool = toolbar && toolbar.querySelector('[data-tool="boards"]');
    var btnWalls = toolbar && toolbar.querySelector('[data-tool="walls"]');
    var panel = document.getElementById('boards-panel');
    var btnAdd = document.getElementById('add-board');
    var btnRot = document.getElementById('rotate-board');
    var btnDel = document.getElementById('delete-board');
    var unlockBox = document.getElementById('unlock-main');
    var snapBox = document.getElementById('board-snap-toggle'); // mirrors #snap-toggle
    var wallSnapBox = document.getElementById('snap-toggle');
    var sizeInputs = { w: document.getElementById('board-w'), d: document.getElementById('board-d'), h: document.getElementById('board-h') };
    var status = document.getElementById('board-status');
    var standName = document.getElementById('board-stand');
    var list = document.getElementById('board-list');
    var label = document.getElementById('board-label');
    var boardPower = document.getElementById('board-power');

    function inTop() {
      return EC.mode === 'top';
    }
    function selectedBoard() {
      var sel = EC.state && EC.state.selection;
      if (!sel || sel.type !== 'board') return null;
      var i = indexOf(EC.state.layout, sel.id);
      return i < 0 ? null : EC.state.layout.boards[i];
    }
    function currentStand() {
      var b = selectedBoard();
      return b && b.kind === 'stand' ? b.standId : currentStandId;
    }
    function opts() {
      return { snapOn: !!EC.state.snapOn, unlockMain: unlockMain };
    }
    function render() {
      if (typeof api.render === 'function') api.render();
    }
    function setStatus(text) {
      if (status) status.textContent = text || '';
    }

    function fillSizes(b) {
      ['w', 'd', 'h'].forEach(function (k) {
        var el = sizeInputs[k];
        if (!el) return;
        el.value = b ? String(b[k]) : '';
        el.disabled = !b || isLocked(b, { unlockMain: unlockMain });
        el.removeAttribute('aria-invalid');
      });
    }
    function fillList() {
      var sid = currentStand();
      if (standName) standName.textContent = sid ? 'Stand ' + sid : 'Nessuno stand selezionato';
      if (!list) return;
      while (list.firstChild) list.removeChild(list.firstChild);
      var sel = selectedBoard();
      boardsOf(EC.state.layout, sid).forEach(function (b) {
        var li = document.createElement('li');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = b.id;
        btn.setAttribute('data-board-id', b.id);
        btn.setAttribute('aria-pressed', sel && sel.id === b.id ? 'true' : 'false');
        li.appendChild(btn);
        list.appendChild(li);
      });
    }
    function syncUi() {
      if (btnTool) {
        btnTool.hidden = !inTop();
        btnTool.classList.toggle('active', active);
        btnTool.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (panel) panel.hidden = !(active && inTop());
      var b = selectedBoard();
      var editableSel = !!b && !isLocked(b, { unlockMain: unlockMain });
      if (btnRot) btnRot.disabled = !editableSel;
      if (btnDel) btnDel.disabled = !editableSel;
      if (unlockBox) unlockBox.checked = unlockMain;
      if (snapBox) snapBox.checked = !!EC.state.snapOn;
      fillSizes(b);
      fillList();
      if (boardPower) boardPower.textContent = b && EC.powerCore ? EC.powerCore.powerText(EC.state.layout, b.id) || '' : '';
    }

    // ---- overlay (selection highlight) and label, visual only ------------
    var overlay = new THREE.Group();
    overlay.name = 'boardOverlay';
    overlay.userData.kind = 'boardOverlay';
    overlay.visible = false;
    var hlMat = new THREE.MeshBasicMaterial({ color: HIGHLIGHT_COLORS.selected, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
    var highlight = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hlMat);
    highlight.userData.kind = 'boardOverlay';
    highlight.renderOrder = 10;
    overlay.add(highlight);
    api.scene.add(overlay);

    function pxPerM(cam) {
      var w = canvas.clientWidth || window.innerWidth;
      return cam && cam.isOrthographicCamera ? w * cam.zoom / (cam.right - cam.left) : 0;
    }
    function toClient(x, z, cam) {
      var v = new THREE.Vector3(x, 0, z).project(cam);
      var r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    }
    function showLabel(b, cam) {
      var visible = !!(b && cam && inTop() && cam.isOrthographicCamera && !(editor.isActive && editor.isActive()));
      if (label) {
        if (!visible) {
          label.hidden = true;
        } else {
          // Anchor on the top edge (screen up = -Z) of the rotated footprint.
          var ext = Math.abs(b.w / 2 * Math.sin(b.rot)) + Math.abs(b.d / 2 * Math.cos(b.rot));
          var p = toClient(b.x, b.z - ext, cam);
          label.textContent = labelText(distances(b, EC.state.layout.walls, C.hall));
          label.style.left = p.x + 'px';
          label.style.top = (p.y - LABEL_GAP_PX) + 'px';
          label.hidden = false;
        }
      }
      return visible;
    }

    var prevBefore = api.scene.onBeforeRender;
    api.scene.onBeforeRender = function (renderer, scene, camera) {
      if (typeof prevBefore === 'function') prevBefore.apply(this, arguments);
      var b = selectedBoard();
      var ppm = pxPerM(camera);
      overlay.visible = showLabel(b, camera) && ppm > 0;
      if (!overlay.visible) return;
      var m = 2 * HIGHLIGHT_PX / ppm;
      hlMat.color.setHex(isLocked(b, { unlockMain: unlockMain }) ? HIGHLIGHT_COLORS.locked : HIGHLIGHT_COLORS.selected);
      highlight.position.set(b.x, b.h + 0.02, b.z);
      highlight.rotation.set(0, b.rot, 0);
      highlight.scale.set(b.w + m, 0.01, b.d + m);
      overlay.updateMatrixWorld(true);
    };

    // ---- edits ----------------------------------------------------------
    function commit(res) {
      if (!res) return false;
      EC.state.layout = res.layout;
      EC.rebuild(); // renders: the label and highlight follow
      if (typeof EC.refreshWarnings === 'function') EC.refreshWarnings(); // also autosaves
      syncUi();
      return true;
    }
    function selectBoard(id) {
      if (id !== null && id !== undefined && indexOf(EC.state.layout, id) < 0) return false;
      EC.state.selection = id ? { type: 'board', id: id } : null;
      var b = selectedBoard();
      if (b && b.kind === 'stand') currentStandId = b.standId;
      syncUi();
      render();
      return true;
    }
    function setActive(on) {
      active = !!on;
      if (active && editor.isActive && editor.isActive()) editor.setActive(false); // walls tool off first
      if (active && editor.isCablesActive && editor.isCablesActive()) editor.setCablesActive(false); // and "Cavi"
      if (!active) {
        cancelDrag();
        currentStandId = null;
        if (EC.state.selection && EC.state.selection.type === 'board') EC.state.selection = null;
      }
      syncUi();
      render();
      return active;
    }

    Object.assign(editor, {
      addBoard: function (standId, x, z) {
        var res = add(EC.state.layout, standId, x, z, opts());
        return commit(res) ? res.boardId : null;
      },
      moveBoard: function (id, x, z) { return commit(move(EC.state.layout, id, x, z, opts())); },
      rotateBoard: function (id) { return commit(rotate(EC.state.layout, id, opts())); },
      deleteBoard: function (id) {
        var res = remove(EC.state.layout, id, opts());
        var sel = EC.state.selection;
        if (res && sel && sel.type === 'board' && sel.id === id) EC.state.selection = null;
        return commit(res);
      },
      setBoardSize: function (id, w, d, h) { return commit(setSize(EC.state.layout, id, w, d, h, opts())); },
      selectBoard: selectBoard,
      isBoardsActive: function () { return active; },
      setBoardsActive: setActive,
      setMainUnlocked: function (on) {
        unlockMain = !!on;
        syncUi();
        render();
        return unlockMain;
      },
      isMainUnlocked: function () { return unlockMain; },
      boardLabelText: function () {
        var b = selectedBoard();
        return b ? labelText(distances(b, EC.state.layout.walls, C.hall)) : null;
      }
    });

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
    function pickBoard(clientX, clientY) {
      var cam = EC.getActiveCamera();
      var meshes = [];
      api.root.boards.traverse(function (o) { if (o.isMesh && o.userData.kind === 'board') meshes.push(o); });
      raycaster.setFromCamera(ndc(clientX, clientY), cam);
      var hits = raycaster.intersectObjects(meshes, false);
      if (hits.length) return hits[0].object.userData.boardId;
      // Small boards seen from far above: accept the footprint grown by a few pixels.
      var p = worldAt(clientX, clientY);
      var ppm = pxPerM(cam);
      if (!p || !ppm) return null;
      var tol = PICK_TOL_PX / ppm;
      var best = null;
      EC.state.layout.boards.forEach(function (b) {
        var dx = p.x - b.x;
        var dz = p.z - b.z;
        var cos = Math.cos(b.rot);
        var sin = Math.sin(b.rot);
        // Inverse of the rotation about +Y used by the mesh (rotation.y = rot).
        var lx = dx * cos - dz * sin;
        var lz = dx * sin + dz * cos;
        if (Math.abs(lx) <= b.w / 2 + tol && Math.abs(lz) <= b.d / 2 + tol) {
          var d = Math.hypot(dx, dz);
          if (!best || d < best.d) best = { d: d, id: b.id };
        }
      });
      return best && best.id;
    }
    function standAt(p) {
      return core.standAt(EC.state.layout, p);
    }

    // ---- pointer input (window capture: runs before walk.js) ------------
    function cancelDrag() {
      if (drag) {
        try { canvas.releasePointerCapture(drag.pointerId); } catch (err) { /* not captured */ }
      }
      drag = null;
    }
    function swallow(e) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    }

    window.addEventListener('pointerdown', function (e) {
      if (e.target !== canvas || !active || !inTop()) return;
      if (drag) { swallow(e); return; } // a second finger during a board drag: ignore
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var id = pickBoard(e.clientX, e.clientY);
      if (!id) { // empty floor: pick the stand under the pointer, deselect, let walk.js pan
        var p = worldAt(e.clientX, e.clientY);
        currentStandId = (p && standAt(p)) || null;
        if (EC.state.selection) selectBoard(null);
        else syncUi();
        return;
      }
      selectBoard(id);
      swallow(e); // a press on a board never pans
      var b = selectedBoard();
      var start = worldAt(e.clientX, e.clientY);
      if (!b || !start || isLocked(b, { unlockMain: unlockMain })) return;
      drag = { pointerId: e.pointerId, id: b.id, startLayout: EC.state.layout, start: start, board: Object.assign({}, b), sx: e.clientX, sy: e.clientY, moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      canvas.style.cursor = 'move';
    }, true);

    window.addEventListener('pointermove', function (e) {
      if (!drag) {
        if (e.target === canvas && active && inTop() && e.buttons === 0) {
          canvas.style.cursor = pickBoard(e.clientX, e.clientY) ? 'move' : 'grab';
        }
        return;
      }
      if (e.pointerId !== drag.pointerId) { if (e.target === canvas) swallow(e); return; }
      swallow(e);
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_START_PX) return;
      drag.moved = true;
      var p = worldAt(e.clientX, e.clientY);
      if (!p) return;
      var res = move(drag.startLayout, drag.id, drag.board.x + p.x - drag.start.x, drag.board.z + p.z - drag.start.z, opts());
      if (!res) return;
      var now = EC.state.layout.boards[indexOf(EC.state.layout, drag.id)];
      var next = res.layout.boards[indexOf(res.layout, drag.id)];
      if (now && next.x === now.x && next.z === now.z) return; // nothing changed: no rebuild
      commit(res);
    }, true);

    function pointerEnd(e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      var id = drag.id;
      var moved = drag.moved;
      cancelDrag();
      canvas.style.cursor = 'grab';
      e.stopPropagation();
      // Dropped inside another stand: the board (and the stand list) follow it.
      if (moved && commit(reassignStand(EC.state.layout, id))) {
        var b = selectedBoard();
        if (b && b.id === id) {
          currentStandId = b.standId;
          syncUi();
        }
      }
    }
    window.addEventListener('pointerup', pointerEnd, true);
    window.addEventListener('pointercancel', pointerEnd, true);

    // ---- keyboard -------------------------------------------------------
    function typing(t) {
      if (!t) return false;
      if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
      return t.tagName === 'INPUT' && ['checkbox', 'radio', 'button', 'submit'].indexOf(t.type) === -1;
    }
    document.addEventListener('keydown', function (e) {
      if (!active || !inTop() || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      var b = selectedBoard();
      if (!b) return;
      var isRot = e.code === 'KeyR' || e.key === 'r' || e.key === 'R';
      var isDel = e.code === 'Delete' || e.key === 'Delete' || e.key === 'Backspace';
      if (!isRot && !isDel) return;
      e.preventDefault();
      if (drag) return; // R / Canc mid-drag would fight the drag: ignore them
      if (isRot) editor.rotateBoard(b.id);
      else editor.deleteBoard(b.id);
    });

    // ---- buttons and inputs ---------------------------------------------
    function standCentre(sid) {
      var s = core.standBoxes(EC.state.layout)[sid];
      if (s) return { x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2 };
      var cam = EC.nav && EC.nav.topCamera;
      return cam ? { x: cam.position.x, z: cam.position.z } : { x: C.hall.length / 2, z: C.hall.width / 2 };
    }
    if (btnTool) btnTool.addEventListener('click', function () { setActive(!active); });
    // Registered after the wall editor's own listener: "Pareti" switching on turns "Quadretti" off.
    if (btnWalls) btnWalls.addEventListener('click', function () {
      if (active && editor.isActive && editor.isActive()) setActive(false);
    });
    if (btnAdd) btnAdd.addEventListener('click', function () {
      var picked = currentStand();
      var sid = picked || 's1';
      var n = boardsOf(EC.state.layout, sid).length;
      var c = standCentre(sid);
      var id = editor.addBoard(sid, c.x + ADD_OFFSETS_X[n % 3], c.z + ADD_OFFSETS_Z[Math.floor(n / 3) % ADD_OFFSETS_Z.length]);
      if (id) selectBoard(id);
      if (id) setStatus(picked ? '' : 'Nessuno stand selezionato: aggiunto a s1');
    });
    if (btnRot) btnRot.addEventListener('click', function () {
      var b = selectedBoard();
      if (b) editor.rotateBoard(b.id);
    });
    if (btnDel) btnDel.addEventListener('click', function () {
      var b = selectedBoard();
      if (b) editor.deleteBoard(b.id);
    });
    if (unlockBox) unlockBox.addEventListener('change', function () { editor.setMainUnlocked(unlockBox.checked); });
    // Snap: one setting (EC.state.snapOn), two checkboxes kept in sync.
    if (snapBox) snapBox.addEventListener('change', function () {
      EC.state.snapOn = !!snapBox.checked;
      if (wallSnapBox) wallSnapBox.checked = EC.state.snapOn;
    });
    if (wallSnapBox) wallSnapBox.addEventListener('change', function () { // after the wall editor's own listener
      if (snapBox) snapBox.checked = !!wallSnapBox.checked;
    });
    function readSize(el) {
      var t = el ? String(el.value).trim() : '';
      return t === '' ? NaN : Number(t);
    }
    function applySize(e) {
      var b = selectedBoard();
      if (!b) return;
      var ok = editor.setBoardSize(b.id, readSize(sizeInputs.w), readSize(sizeInputs.d), readSize(sizeInputs.h));
      if (ok) {
        setStatus('');
        return;
      }
      fillSizes(selectedBoard()); // back to the board's values
      if (e && e.target) e.target.setAttribute('aria-invalid', 'true');
      setStatus(isLocked(b, { unlockMain: unlockMain }) ? 'Quadro principale bloccato' : 'Valore non valido: serve un numero maggiore di 0');
    }
    ['w', 'd', 'h'].forEach(function (k) {
      if (sizeInputs[k]) sizeInputs[k].addEventListener('change', applySize);
    });
    if (list) list.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-board-id]') : null;
      if (t) selectBoard(t.getAttribute('data-board-id'));
    });

    window.addEventListener('ec:modechange', function () {
      cancelDrag();
      syncUi();
    });

    syncUi();
    return editor;
  }

  API.initBoards = initBoards;
  window.EC = Object.assign(window.EC || {}, API);
})();
