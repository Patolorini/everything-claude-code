/*
 * Espocentro Padiglione A - wall editor ("Pareti" tool, top view).
 *
 * Pure part (Node and browser), EC.editorCore:
 *   move(layout, id, dx, dz, opts)        translate a wall; the delta is limited
 *                                         so the whole wall stays in the hall
 *                                         (shape and length preserved).
 *   stretch(layout, id, ep, x, z, opts)   move endpoint ep (1|2) to (x, z),
 *                                         clamped to the hall.
 *   rotate(layout, id, deg, opts)         rotate about the wall centre (+deg
 *                                         turns +X towards +Z: clockwise in
 *                                         the top view); endpoints clamped.
 *   remove(layout, id)                    delete one wall.
 *   add(layout, standId|null, x, z, opts) a 3 m wall along X centred on (x, z)
 *                                         (shifted inside the hall); standId
 *                                         null starts a new stand 's<max+1>'.
 *   Each returns {layout, wallId} with a NEW layout (the input is never
 *   mutated), or null when rejected: unknown id, bad arguments, or a
 *   degenerate result (isDegenerate). opts = {snapOn (default true), step
 *   (default CONFIG.snap), hall (default CONFIG.hall)}. With snapOn, stretch,
 *   rotate and add put every coordinate they set on the snap grid; move snaps
 *   endpoint 1 and carries endpoint 2 along by the same delta, so a wall that
 *   is off the grid keeps its off-grid endpoint 2 until it is stretched.
 *
 * Browser part, EC.initEditor(canvas, toolbar) -> EC.editor (once only):
 *   EC.editor.moveWall(id, dx, dz), stretchWall(id, 1|2, x, z),
 *   rotateWall(id, deg), deleteWall(id), addWall(standId|null, x, z):
 *   apply the core edit to EC.state.layout with EC.state.snapOn, then
 *   EC.rebuild() and EC.refreshWarnings() (when defined). They return true,
 *   or false when the edit is rejected (the layout is left as it was).
 *   Also: select(id|null), isActive(), setActive(bool), pickAt(clientX,
 *   clientY) -> {wallId, via:'raycast'|'near'}|null, handleScreenPositions()
 *   -> {e1, e2, rotate} in client px | null, lastAddedId.
 *   EC.state.selection is {type:'wall', id} or null.
 *   UI: toolbar button [data-tool="walls"] "Pareti", shown only in top view,
 *   toggles the tool; #editor-panel holds "Aggiungi parete" (#add-wall), a
 *   "Snap" checkbox (#snap-toggle), rotate and delete buttons. With the tool
 *   on, in top view: a click picks a wall (raycast of the active camera
 *   against stand wall meshes only - lanterns and rods are ignored - falling
 *   back to the nearest wall within a few pixels), dragging its body moves
 *   it, the square endpoint handles stretch it, the round rotate handle turns it
 *   (15 degree steps with snap on); R rotates by 15 degrees, Canc/Delete
 *   deletes (both ignored while a wall is being dragged). A drag step that
 *   leaves the wall's coordinates unchanged commits and rebuilds nothing.
 *   A press on empty floor clears the selection and pans as usual.
 *   Pointer events are taken in the window capture phase, so while a wall is
 *   dragged walk.js never sees them and the view does not pan; mouse, pen and
 *   touch all work. Highlight and handles live in their own scene group (not
 *   in root.stands), are laid out in scene.onBeforeRender at a constant pixel
 *   size and are never picked or counted as walls.
 *
 * Classic script with a UMD tail; load after geometry.js and walk.js.
 */
(function () {
  'use strict';

  var ADD_LEN = 3; // m, "Aggiungi parete"
  var KEY_ROT = 15; // degrees, R key / rotate button / rotate handle step

  function deps() {
    if (typeof module !== 'undefined') {
      var g = require('./geometry.js');
      return { C: require('./config.js').CONFIG, snap: g.snap, clampToHall: g.clampToHall, isDegenerate: g.isDegenerate };
    }
    var EC = window.EC;
    return { C: EC.CONFIG, snap: EC.snap, clampToHall: EC.clampToHall, isDegenerate: EC.isDegenerate };
  }

  function fin() {
    for (var i = 0; i < arguments.length; i++) if (typeof arguments[i] !== 'number' || !Number.isFinite(arguments[i])) return false;
    return true;
  }

  // Strip float drift (1.2000000000000002) and -0.
  function clean(v) {
    return parseFloat(v.toFixed(9)) + 0;
  }

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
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
      s: function (v) { return d.snap(v, step, snapOn); },
      pt: function (x, z) {
        var p = d.clampToHall({ x: d.snap(x, step, snapOn), z: d.snap(z, step, snapOn) }, hall, 0);
        return { x: clean(p.x), z: clean(p.z) };
      }
    };
  }

  function indexOf(layout, id) {
    if (!layout || !Array.isArray(layout.walls)) return -1;
    for (var i = 0; i < layout.walls.length; i++) if (layout.walls[i].id === id) return i;
    return -1;
  }

  // New layout with walls[i] replaced by w, or null if w is not acceptable.
  function withWall(layout, i, w, c) {
    if (!fin(w.x1, w.z1, w.x2, w.z2) || c.d.isDegenerate(w)) return null;
    var walls = layout.walls.slice();
    walls[i] = w;
    return { layout: Object.assign({}, layout, { walls: walls }), wallId: w.id };
  }

  function move(layout, id, dx, dz, opts) {
    var i = indexOf(layout, id);
    if (i < 0 || !fin(dx, dz)) return null;
    var c = ctx(opts);
    var w = layout.walls[i];
    var L = c.hall.length;
    var W = c.hall.width;
    var minX = Math.min(w.x1, w.x2);
    var maxX = Math.max(w.x1, w.x2);
    var minZ = Math.min(w.z1, w.z2);
    var maxZ = Math.max(w.z1, w.z2);
    // Snap the moved first endpoint, then carry the second along (shape kept).
    var tx = clamp(c.s(w.x1 + clamp(dx, -minX, L - maxX)) - w.x1, -minX, L - maxX);
    var tz = clamp(c.s(w.z1 + clamp(dz, -minZ, W - maxZ)) - w.z1, -minZ, W - maxZ);
    return withWall(layout, i, Object.assign({}, w, {
      x1: clean(w.x1 + tx), z1: clean(w.z1 + tz), x2: clean(w.x2 + tx), z2: clean(w.z2 + tz)
    }), c);
  }

  function stretch(layout, id, ep, x, z, opts) {
    var i = indexOf(layout, id);
    if (i < 0 || (ep !== 1 && ep !== 2) || !fin(x, z)) return null;
    var c = ctx(opts);
    var p = c.pt(x, z);
    var patch = ep === 1 ? { x1: p.x, z1: p.z } : { x2: p.x, z2: p.z };
    return withWall(layout, i, Object.assign({}, layout.walls[i], patch), c);
  }

  function rotate(layout, id, deg, opts) {
    var i = indexOf(layout, id);
    if (i < 0 || !fin(deg)) return null;
    var c = ctx(opts);
    var w = layout.walls[i];
    var cx = (w.x1 + w.x2) / 2;
    var cz = (w.z1 + w.z2) / 2;
    var a = deg * Math.PI / 180;
    var cos = Math.cos(a);
    var sin = Math.sin(a);
    function turn(x, z) {
      var vx = x - cx;
      var vz = z - cz;
      return c.pt(cx + vx * cos - vz * sin, cz + vx * sin + vz * cos);
    }
    var p1 = turn(w.x1, w.z1);
    var p2 = turn(w.x2, w.z2);
    return withWall(layout, i, Object.assign({}, w, { x1: p1.x, z1: p1.z, x2: p2.x, z2: p2.z }), c);
  }

  function remove(layout, id) {
    var i = indexOf(layout, id);
    if (i < 0) return null;
    var walls = layout.walls.slice();
    walls.splice(i, 1);
    return { layout: Object.assign({}, layout, { walls: walls }), wallId: id };
  }

  function maxSuffix(ids, re) {
    var n = 0;
    ids.forEach(function (s) {
      var m = re.exec(s);
      if (m) n = Math.max(n, parseInt(m[1], 10));
    });
    return n;
  }

  function add(layout, standId, x, z, opts) {
    if (!layout || !Array.isArray(layout.walls) || !fin(x, z)) return null;
    if (standId !== null && standId !== undefined && (typeof standId !== 'string' || !standId)) return null;
    var c = ctx(opts);
    var half = ADD_LEN / 2;
    var cx = clamp(c.s(x), half, c.hall.length - half);
    var cz = clamp(c.s(z), 0, c.hall.width);
    var sid = standId;
    if (!sid) {
      sid = 's' + (maxSuffix(layout.walls.map(function (w) { return w.standId; }), /^s(\d+)$/) + 1);
    }
    var ids = layout.walls.map(function (w) { return w.id; });
    var esc = sid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var n = maxSuffix(ids, new RegExp('^' + esc + '-w(\\d+)$')) + 1;
    while (ids.indexOf(sid + '-w' + n) !== -1) n++;
    var w = { id: sid + '-w' + n, standId: sid, x1: clean(cx - half), z1: clean(cz), x2: clean(cx + half), z2: clean(cz) };
    if (c.d.isDegenerate(w)) return null;
    return { layout: Object.assign({}, layout, { walls: layout.walls.concat([w]) }), wallId: w.id };
  }

  var core = { move: move, stretch: stretch, rotate: rotate, remove: remove, add: add };
  // Overlay colours (hex): neutral greys, so only the boards carry colour.
  var OVERLAY_COLORS = {
    highlight: 0x262626, // dark band over the white panels and the grey floor
    stem: 0x262626,
    endpoint: 0xffffff,
    endpointRing: 0x1e1e1e,
    rotate: 0x1e1e1e,
    rotateRing: 0xffffff
  };

  var API = { editorCore: core, OVERLAY_COLORS: OVERLAY_COLORS };

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser tool
  // ===========================================================================

  var HANDLE_R_PX = 9; // drawn handle radius
  var HANDLE_HIT_PX = 14; // grab radius around a handle
  var PICK_TOL_PX = 8; // nearest-wall fallback tolerance
  var ROT_OFFSET_PX = 34; // rotate handle distance from the wall centre
  var DRAG_START_PX = 3; // movement before a press becomes a drag

  function initEditor(canvas, toolbar) {
    var EC = window.EC;
    if (EC.editor) return EC.editor; // once only: never register the listeners twice
    var THREE = window.THREE;
    var api = EC.api;
    var C = EC.CONFIG;

    var active = false;
    var drag = null; // {pointerId, kind:'move'|'e1'|'e2'|'rotate', id, startLayout, start:{x,z}, sx, sy, moved, angle0}

    // ---- UI -------------------------------------------------------------
    var btnTool = toolbar && toolbar.querySelector('[data-tool="walls"]');
    var panel = document.getElementById('editor-panel');
    var btnAdd = document.getElementById('add-wall');
    var btnRot = document.getElementById('rotate-wall');
    var btnDel = document.getElementById('delete-wall');
    var snapBox = document.getElementById('snap-toggle');

    function inTop() {
      return EC.mode === 'top';
    }
    function selectedWall() {
      var sel = EC.state && EC.state.selection;
      if (!sel || sel.type !== 'wall') return null;
      var walls = EC.state.layout.walls;
      for (var i = 0; i < walls.length; i++) if (walls[i].id === sel.id) return walls[i];
      return null;
    }
    function syncUi() {
      if (btnTool) {
        btnTool.hidden = !inTop();
        btnTool.classList.toggle('active', active);
        btnTool.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (panel) panel.hidden = !(active && inTop());
      var has = !!selectedWall();
      if (btnRot) btnRot.disabled = !has;
      if (btnDel) btnDel.disabled = !has;
      if (snapBox) snapBox.checked = !!EC.state.snapOn;
    }
    function render() {
      if (typeof api.render === 'function') api.render();
    }

    // ---- overlay (highlight + handles), visual only ---------------------
    var overlay = new THREE.Group();
    overlay.name = 'editorOverlay';
    overlay.userData.kind = 'editorOverlay';
    overlay.visible = false;
    function overlayMat(color, opacity) {
      return new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthTest: false, depthWrite: false });
    }
    var box = new THREE.BoxGeometry(1, 1, 1);
    var disc = new THREE.CylinderGeometry(1, 1, 1, 24);
    var highlight = new THREE.Mesh(box, overlayMat(OVERLAY_COLORS.highlight, 0.85));
    var stem = new THREE.Mesh(box, overlayMat(OVERLAY_COLORS.stem, 0.9));
    var square = new THREE.BoxGeometry(1.7, 1, 1.7); // about the disc's area
    function handle(color, ringColor, geo) {
      var g = new THREE.Group();
      var outer = new THREE.Mesh(geo, overlayMat(ringColor, 1));
      var inner = new THREE.Mesh(geo, overlayMat(color, 1));
      inner.scale.set(0.7, 1, 0.7);
      inner.position.y = 0.01;
      outer.renderOrder = 11;
      inner.renderOrder = 12;
      g.add(outer, inner);
      return g;
    }
    // All grey, so shape tells them apart (and from the round lanterns seen
    // from above): endpoints are light squares in a dark border, the rotate
    // handle is a dark disc in a light ring.
    var h1 = handle(OVERLAY_COLORS.endpoint, OVERLAY_COLORS.endpointRing, square);
    var h2 = handle(OVERLAY_COLORS.endpoint, OVERLAY_COLORS.endpointRing, square);
    var hr = handle(OVERLAY_COLORS.rotate, OVERLAY_COLORS.rotateRing, disc);
    highlight.renderOrder = 10;
    stem.renderOrder = 10;
    overlay.add(highlight, stem, h1, h2, hr);
    overlay.traverse(function (o) { o.userData.kind = o.userData.kind || 'editorOverlay'; });
    api.scene.add(overlay);

    function pxPerM(cam) {
      cam = cam || EC.getActiveCamera();
      var w = canvas.clientWidth || window.innerWidth;
      return cam && cam.isOrthographicCamera ? w * cam.zoom / (cam.right - cam.left) : 0;
    }
    // World positions of the handles of wall w at the given scale.
    function handleWorld(w, ppm) {
      var cx = (w.x1 + w.x2) / 2;
      var cz = (w.z1 + w.z2) / 2;
      var len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1) || 1;
      var off = ROT_OFFSET_PX / ppm;
      // Perpendicular (-dz, dx): on screen this is towards +Z (down) for a wall along +X.
      return {
        e1: { x: w.x1, z: w.z1 },
        e2: { x: w.x2, z: w.z2 },
        c: { x: cx, z: cz },
        rotate: { x: cx - (w.z2 - w.z1) / len * off, z: cz + (w.x2 - w.x1) / len * off }
      };
    }

    var prevBefore = api.scene.onBeforeRender;
    api.scene.onBeforeRender = function (renderer, scene, camera) {
      if (typeof prevBefore === 'function') prevBefore.apply(this, arguments);
      var w = selectedWall();
      var ppm = camera && camera.isOrthographicCamera ? pxPerM(camera) : 0;
      overlay.visible = !!(active && inTop() && w && ppm > 0);
      if (!overlay.visible) return;
      var y = C.wallHeight + 1; // above the lanterns; depthTest is off anyway
      var hw = handleWorld(w, ppm);
      var len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
      var ang = -Math.atan2(w.z2 - w.z1, w.x2 - w.x1);
      highlight.position.set(hw.c.x, y, hw.c.z);
      highlight.rotation.set(0, ang, 0);
      highlight.scale.set(len + 4 / ppm, 0.01, 6 / ppm);
      var sx = hw.rotate.x - hw.c.x;
      var sz = hw.rotate.z - hw.c.z;
      stem.position.set(hw.c.x + sx / 2, y, hw.c.z + sz / 2);
      stem.rotation.set(0, -Math.atan2(sz, sx), 0);
      stem.scale.set(Math.hypot(sx, sz), 0.01, 2 / ppm);
      var r = HANDLE_R_PX / ppm;
      [[h1, hw.e1], [h2, hw.e2], [hr, hw.rotate]].forEach(function (p) {
        p[0].position.set(p[1].x, y + 0.05, p[1].z);
        p[0].scale.set(r, 0.01, r);
      });
      overlay.updateMatrixWorld(true);
    };

    // ---- edits ----------------------------------------------------------
    function opts() {
      return { snapOn: !!EC.state.snapOn };
    }
    function commit(res) {
      if (!res) return false;
      EC.state.layout = res.layout;
      EC.rebuild();
      if (typeof EC.refreshWarnings === 'function') EC.refreshWarnings();
      syncUi();
      return true;
    }
    function select(id) {
      EC.state.selection = id ? { type: 'wall', id: id } : null;
      syncUi();
      render();
    }
    var editor = {
      moveWall: function (id, dx, dz) { return commit(core.move(EC.state.layout, id, dx, dz, opts())); },
      stretchWall: function (id, ep, x, z) { return commit(core.stretch(EC.state.layout, id, ep, x, z, opts())); },
      rotateWall: function (id, deg) { return commit(core.rotate(EC.state.layout, id, deg, opts())); },
      deleteWall: function (id) {
        var res = core.remove(EC.state.layout, id);
        var sel = EC.state.selection;
        if (res && sel && sel.type === 'wall' && sel.id === id) EC.state.selection = null;
        return commit(res);
      },
      addWall: function (standId, x, z) {
        var res = core.add(EC.state.layout, standId, x, z, opts());
        if (res) editor.lastAddedId = res.wallId;
        return commit(res);
      },
      lastAddedId: null,
      select: select,
      isActive: function () { return active; },
      setActive: function (on) {
        active = !!on;
        if (!active) { cancelDrag(); EC.state.selection = null; }
        syncUi();
        render();
        return active;
      },
      pickAt: pickAt,
      handleScreenPositions: function () {
        var w = selectedWall();
        var cam = EC.getActiveCamera();
        var ppm = pxPerM(cam);
        if (!w || !active || !inTop() || !ppm) return null;
        var hw = handleWorld(w, ppm);
        return { e1: toClient(hw.e1, cam), e2: toClient(hw.e2, cam), rotate: toClient(hw.rotate, cam) };
      }
    };

    // ---- picking --------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    function ndc(clientX, clientY) {
      var r = canvas.getBoundingClientRect();
      return new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    }
    function toClient(p, cam) {
      var v = new THREE.Vector3(p.x, C.wallHeight, p.z).project(cam);
      var r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    }
    function worldAt(clientX, clientY) {
      raycaster.setFromCamera(ndc(clientX, clientY), EC.getActiveCamera());
      var hit = raycaster.ray.intersectPlane(floor, new THREE.Vector3());
      return hit ? { x: hit.x, z: hit.z } : null;
    }
    function pickAt(clientX, clientY) {
      var cam = EC.getActiveCamera();
      // Stand wall panels only (rebuild replaces them: collect every time).
      var meshes = [];
      api.root.stands.traverse(function (o) { if (o.isMesh && o.userData.kind === 'standWall') meshes.push(o); });
      raycaster.setFromCamera(ndc(clientX, clientY), cam);
      var hits = raycaster.intersectObjects(meshes, false);
      if (hits.length) return { wallId: hits[0].object.userData.wallId, via: 'raycast' };
      // Thin panels seen from above: accept the nearest wall within a few pixels.
      var p = worldAt(clientX, clientY);
      var ppm = pxPerM(cam);
      if (!p || !ppm) return null;
      var best = null;
      EC.state.layout.walls.forEach(function (w) {
        var d = EC.distPointToSegment(p, { x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 });
        if (d * ppm <= PICK_TOL_PX && (!best || d < best.d)) best = { d: d, id: w.id };
      });
      return best ? { wallId: best.id, via: 'near' } : null;
    }
    function handleAt(clientX, clientY) {
      var pos = editor.handleScreenPositions();
      if (!pos) return null;
      var best = null;
      ['e1', 'e2', 'rotate'].forEach(function (k) {
        var d = Math.hypot(pos[k].x - clientX, pos[k].y - clientY);
        if (d <= HANDLE_HIT_PX && (!best || d < best.d)) best = { d: d, kind: k };
      });
      return best && best.kind;
    }

    // ---- pointer input (window capture: runs before walk.js) ------------
    function cancelDrag() {
      if (drag) {
        try { canvas.releasePointerCapture(drag.pointerId); } catch (err) { /* not captured */ }
      }
      drag = null;
    }
    function wallIn(layout, id) {
      var i = indexOf(layout, id);
      return i < 0 ? null : layout.walls[i];
    }
    function sameWall(a, b) {
      return !!a && !!b && a.x1 === b.x1 && a.z1 === b.z1 && a.x2 === b.x2 && a.z2 === b.z2;
    }
    function swallow(e) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    }

    window.addEventListener('pointerdown', function (e) {
      if (e.target !== canvas || !active || !inTop()) return;
      if (drag) { swallow(e); return; } // a second finger during a wall drag: ignore
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var kind = handleAt(e.clientX, e.clientY);
      var w = kind ? selectedWall() : null;
      if (!kind) {
        var pick = pickAt(e.clientX, e.clientY);
        if (!pick) { // empty floor: deselect and let walk.js pan
          if (EC.state.selection) select(null);
          return;
        }
        select(pick.wallId);
        w = selectedWall();
        kind = 'move';
      }
      var start = worldAt(e.clientX, e.clientY);
      if (!w || !start) return;
      drag = {
        pointerId: e.pointerId, kind: kind, id: w.id, startLayout: EC.state.layout, start: start,
        wall: Object.assign({}, w), sx: e.clientX, sy: e.clientY, moved: false,
        angle0: Math.atan2(start.z - (w.z1 + w.z2) / 2, start.x - (w.x1 + w.x2) / 2)
      };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      canvas.style.cursor = kind === 'move' ? 'move' : 'crosshair';
      swallow(e);
    }, true);

    window.addEventListener('pointermove', function (e) {
      if (!drag) {
        // Hover feedback only.
        if (e.target === canvas && active && inTop() && e.buttons === 0) {
          var over = handleAt(e.clientX, e.clientY) || (pickAt(e.clientX, e.clientY) ? 'move' : null);
          canvas.style.cursor = over === 'move' ? 'move' : over ? 'crosshair' : 'grab';
        }
        return;
      }
      if (e.pointerId !== drag.pointerId) { if (e.target === canvas) swallow(e); return; }
      swallow(e);
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_START_PX) return;
      drag.moved = true;
      var p = worldAt(e.clientX, e.clientY);
      if (!p) return;
      var dx = p.x - drag.start.x;
      var dz = p.z - drag.start.z;
      var w = drag.wall;
      var o = opts();
      var res;
      if (drag.kind === 'move') {
        res = core.move(drag.startLayout, drag.id, dx, dz, o);
      } else if (drag.kind === 'e1' || drag.kind === 'e2') {
        var one = drag.kind === 'e1';
        res = core.stretch(drag.startLayout, drag.id, one ? 1 : 2, (one ? w.x1 : w.x2) + dx, (one ? w.z1 : w.z2) + dz, o);
      } else {
        var a = Math.atan2(p.z - (w.z1 + w.z2) / 2, p.x - (w.x1 + w.x2) / 2) - drag.angle0;
        var deg = a * 180 / Math.PI;
        if (o.snapOn) deg = Math.round(deg / KEY_ROT) * KEY_ROT;
        res = deg % 360 === 0 ? { layout: drag.startLayout } : core.rotate(drag.startLayout, drag.id, deg, o);
      }
      // A rejected (degenerate) step keeps the last valid layout; a step that
      // leaves the wall where it already is commits (and rebuilds) nothing.
      if (res && !sameWall(wallIn(res.layout, drag.id), wallIn(EC.state.layout, drag.id))) commit(res);
    }, true);

    function pointerEnd(e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      cancelDrag();
      canvas.style.cursor = 'grab';
      e.stopPropagation();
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
      var w = selectedWall();
      if (!w) return;
      if (drag) { // R / Canc mid-drag would fight the drag: ignore them
        if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R' || e.code === 'Delete' || e.key === 'Delete' || e.key === 'Backspace') e.preventDefault();
        return;
      }
      if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R') {
        editor.rotateWall(w.id, KEY_ROT);
        e.preventDefault();
      } else if (e.code === 'Delete' || e.key === 'Delete' || e.key === 'Backspace') {
        editor.deleteWall(w.id);
        e.preventDefault();
      }
    });

    // ---- buttons --------------------------------------------------------
    if (btnTool) btnTool.addEventListener('click', function () { editor.setActive(!active); });
    if (btnAdd) btnAdd.addEventListener('click', function () {
      var cam = EC.nav && EC.nav.topCamera;
      var w = selectedWall();
      var cx = cam ? cam.position.x : C.hall.length / 2;
      var cz = cam ? cam.position.z : C.hall.width / 2;
      if (editor.addWall(w ? w.standId : null, cx, cz)) select(editor.lastAddedId);
    });
    if (btnRot) btnRot.addEventListener('click', function () {
      var w = selectedWall();
      if (w) editor.rotateWall(w.id, KEY_ROT);
    });
    if (btnDel) btnDel.addEventListener('click', function () {
      var w = selectedWall();
      if (w) editor.deleteWall(w.id);
    });
    if (snapBox) snapBox.addEventListener('change', function () { EC.state.snapOn = !!snapBox.checked; });

    window.addEventListener('ec:modechange', function () {
      cancelDrag();
      syncUi();
    });

    EC.editor = editor;
    syncUi();
    return editor;
  }

  API.initEditor = initEditor;
  window.EC = Object.assign(window.EC || {}, API);
})();
