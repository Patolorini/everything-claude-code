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
 *   remove(layout, id)                    delete one wall; its endpoints leave
 *                                         their joints (a joint left with one
 *                                         endpoint dissolves).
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
 *   Joints ("punti d'incontro", wall.j1 / wall.j2, see config.js): every
 *   endpoint set by move / stretch / rotate carries ALL endpoints of its
 *   joint to the same point (linked walls stretch to follow; joints are not
 *   followed transitively). If any changed wall would be degenerate or
 *   outside the hall the whole edit is rejected (null).
 *   link(layout, idA, endA, idB, endB, opts)  join two endpoints at most
 *       opts.tol (default LINK_TOL = 0.3 m) apart into one joint at endpoint
 *       A's position (snapped with snapOn, clamped); existing joints on
 *       either side merge (A's id wins, else B's, else a new 'j-<n>').
 *       null: unknown id, bad end, same wall, too far, already one joint,
 *       or a member wall would become degenerate.
 *   autoLink(layout, id, tol = 0.3, opts) -> {layout, wallId, links}: links
 *       each endpoint of the wall to every other wall endpoint within tol
 *       (nearest first, rejected links skipped); links = number of link()
 *       calls that succeeded (0: the layout is returned as given); null for
 *       an unknown wall.
 *   unlink(layout, id)  detaches both endpoints (nothing moves; joints left
 *       with one endpoint dissolve); null when unknown or not linked.
 *   jointMembers(layout, jointId) -> [{wallId, end}] in wall order.
 *   joints(layout) -> [{id, x, z, members}] for joints with 2+ endpoints.
 *   linkCandidates(layout, tol = 0.3) -> [{x, z}]: endpoints at most tol
 *       (+1e-9, the same test as link / autoLink) from an endpoint of another
 *       wall they share no joint with (deduped).
 *   jointSizePx(wallPx) -> {hit, r, cand}: grab radius and drawn scale (px)
 *       of a joint node / hollow candidate: hit = clamp(0.25 * wallPx, 6,
 *       15) (r and cand scale with it from 13 and 18), wallPx being the
 *       on-screen length of the shortest wall at that point.
 *   handleSizePx(wallPx) -> {hit, r}: grab radius and drawn radius (px) of
 *       an endpoint handle of the selected wall: hit = min(14,
 *       jointSizePx(wallPx).hit) (r scales from 9), wallPx being the
 *       on-screen length of the shortest wall at that endpoint.
 *   shortestWallAt(layout, x, z) -> length (m) of the shortest wall with an
 *       endpoint at (x, z), Infinity when none.
 *
 * Browser part, EC.initEditor(canvas, toolbar) -> EC.editor (once only):
 *   EC.editor.moveWall(id, dx, dz), stretchWall(id, 1|2, x, z),
 *   rotateWall(id, deg), deleteWall(id), addWall(standId|null, x, z):
 *   apply the core edit to EC.state.layout with EC.state.snapOn, then
 *   EC.rebuild() and EC.refreshWarnings() (when defined). They return true,
 *   or false when the edit is rejected (the layout is left as it was).
 *   linkWalls(idA, endA, idB, endB), unlinkWall(id) -> boolean and
 *   autoLinkWall(id, tol = 0.3) -> number of links made (0: nothing changed).
 *   Also: select(id|null), isActive(), setActive(bool), pickAt(clientX,
 *   clientY) -> {wallId, via:'raycast'|'near'}|null, handleScreenPositions()
 *   -> {e1, e2, rotate} in client px | null, jointScreenPositions() ->
 *   [{id, x, y, members, hit}] and candidateScreenPositions() -> [{x, y}] (client
 *   px; [] while the tool is off or not in top view), lastAddedId.
 *   EC.state.selection is {type:'wall', id} or null.
 *   UI: toolbar button [data-tool="walls"] "Pareti", shown only in top view,
 *   toggles the tool (switching it on turns "Cavi" off; boards.js and
 *   power.js turn "Pareti" off when their tool switches on); #editor-panel holds "Aggiungi parete" (#add-wall), a
 *   "Snap" checkbox (#snap-toggle), rotate and delete buttons, "Collega"
 *   (#link-wall: autoLinkWall of the selected wall) and "Scollega"
 *   (#unlink-wall), and the status line #wall-status (textContent only).
 *   With the tool
 *   on, in top view: a click picks a wall (raycast of the active camera
 *   against stand wall meshes only - lanterns and rods are ignored - falling
 *   back to the nearest wall within a few pixels), dragging its body moves
 *   it, the square endpoint handles stretch it (their size capped like the joint
 *   nodes by handleSizePx, so on a phone the middle of a selected wall still
 *   moves it), the round rotate handle turns it
 *   (15 degree steps with snap on); R rotates by 15 degrees, Canc/Delete
 *   deletes (both ignored while a wall is being dragged). A drag step that
 *   leaves the wall's coordinates unchanged commits and rebuilds nothing.
 *   A press on empty floor clears the selection and pans as usual.
 *   Joint nodes (dark squares in a white border, bigger than the endpoint
 *   handles) and hollow squares around link candidates are always shown
 *   while the tool is on in top view, in their own group 'jointOverlay'
 *   (markers recreated when EC.state.layout is replaced; geometries and
 *   materials shared). Their size is capped by the on-screen length of the
 *   shortest wall at that point (jointSizePx), so on a phone at fit zoom the
 *   middle of a wall stays free. A press inside a joint node's hit radius
 *   (when no handle of the selected wall is under the pointer) drags the
 *   whole joint; a press there that ends without moving selects the wall
 *   under the pointer (pickAt), else the joint's first wall; a press on an
 *   end handle that ends without moving does the same (else keeps the wall). Dropping a
 *   dragged endpoint or joint within 0.3 m of an endpoint of another wall
 *   it is not joined to snaps it exactly onto that endpoint and links them
 *   (the status line says so). Drag steps compare every wall, so a step
 *   that changes nothing (also through a joint) commits nothing.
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
  var LINK_TOL = 0.3; // m: endpoints this close can be joined ("Collega", drop)
  var JOINT_R_PX = 13; // joint node drawn scale (endpoint handles use HANDLE_R_PX = 9)
  var JOINT_HIT_PX = 15; // grab radius around a joint node, at most...
  var JOINT_MIN_PX = 6; // ...and at least (see jointSizePx)
  var CAND_R_PX = 18; // hollow candidate square: drawn around a joint node too
  var HANDLE_R_PX = 9; // endpoint / rotate handle drawn radius, at most (see handleSizePx)
  var HANDLE_HIT_PX = 14; // grab radius around a handle, at most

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

  // ---- joints ---------------------------------------------------------
  // A joint ("punto d'incontro") is every wall endpoint whose j1 / j2 holds
  // the same id; its endpoints always coincide.
  function isJid(j) {
    return typeof j === 'string' && j !== '';
  }
  function okEnd(e) {
    return e === 1 || e === 2;
  }
  function without(w, key) {
    var o = Object.assign({}, w);
    delete o[key];
    return o;
  }

  function jointMembers(layout, jid) {
    var out = [];
    if (!layout || !Array.isArray(layout.walls) || !isJid(jid)) return out;
    layout.walls.forEach(function (w) {
      if (w.j1 === jid) out.push({ wallId: w.id, end: 1 });
      if (w.j2 === jid) out.push({ wallId: w.id, end: 2 });
    });
    return out;
  }

  // Removes the given joint ids from walls (an array of walls, replaced
  // in place by copies) when only one endpoint is left in them.
  function dissolveSingles(walls, jids) {
    jids.forEach(function (jid) {
      if (!isJid(jid)) return;
      var left = [];
      walls.forEach(function (w, k) {
        if (w.j1 === jid) left.push([k, 'j1']);
        if (w.j2 === jid) left.push([k, 'j2']);
      });
      if (left.length === 1) walls[left[0][0]] = without(walls[left[0][0]], left[0][1]);
    });
  }

  function inHall(w, hall) {
    var e = 1e-9;
    return w.x1 >= -e && w.x2 >= -e && w.z1 >= -e && w.z2 >= -e &&
      w.x1 <= hall.length + e && w.x2 <= hall.length + e && w.z1 <= hall.width + e && w.z2 <= hall.width + e;
  }

  // Sets wall endpoints (moves = [{i, end, x, z}]) and carries each one to
  // every endpoint of its joint. Returns the new layout, or null when a
  // changed wall would be non-finite, degenerate or outside the hall: the
  // whole edit is then rejected.
  function propagate(layout, moves, c) {
    var walls = layout.walls.slice();
    var changed = Object.create(null);
    function setEnd(k, end, x, z) {
      if (!changed[k]) walls[k] = Object.assign({}, walls[k]);
      changed[k] = true;
      walls[k]['x' + end] = x;
      walls[k]['z' + end] = z;
    }
    moves.forEach(function (m) {
      var jid = walls[m.i]['j' + m.end];
      if (!isJid(jid)) { setEnd(m.i, m.end, m.x, m.z); return; }
      walls.forEach(function (o, k) {
        if (o.j1 === jid) setEnd(k, 1, m.x, m.z);
        if (o.j2 === jid) setEnd(k, 2, m.x, m.z);
      });
    });
    for (var k in changed) {
      var w = walls[k];
      if (!fin(w.x1, w.z1, w.x2, w.z2) || c.d.isDegenerate(w) || !inHall(w, c.hall)) return null;
    }
    return Object.assign({}, layout, { walls: walls });
  }

  function edited(layout, i, moves, c) {
    var next = propagate(layout, moves, c);
    return next ? { layout: next, wallId: layout.walls[i].id } : null;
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
    return edited(layout, i, [
      { i: i, end: 1, x: clean(w.x1 + tx), z: clean(w.z1 + tz) },
      { i: i, end: 2, x: clean(w.x2 + tx), z: clean(w.z2 + tz) }
    ], c);
  }

  function stretch(layout, id, ep, x, z, opts) {
    var i = indexOf(layout, id);
    if (i < 0 || !okEnd(ep) || !fin(x, z)) return null;
    var c = ctx(opts);
    var p = c.pt(x, z);
    return edited(layout, i, [{ i: i, end: ep, x: p.x, z: p.z }], c);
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
    return edited(layout, i, [{ i: i, end: 1, x: p1.x, z: p1.z }, { i: i, end: 2, x: p2.x, z: p2.z }], c);
  }

  function remove(layout, id) {
    var i = indexOf(layout, id);
    if (i < 0) return null;
    var gone = layout.walls[i];
    var walls = layout.walls.slice();
    walls.splice(i, 1);
    dissolveSingles(walls, [gone.j1, gone.j2]);
    return { layout: Object.assign({}, layout, { walls: walls }), wallId: id };
  }

  function newJointId(layout) {
    var used = Object.create(null);
    layout.walls.forEach(function (w) {
      if (isJid(w.j1)) used[w.j1] = true;
      if (isJid(w.j2)) used[w.j2] = true;
    });
    var n = maxSuffix(Object.keys(used), /^j-(\d+)$/) + 1;
    while (used['j-' + n]) n++;
    return 'j-' + n;
  }

  // Joins endpoint endA of wall idA and endpoint endB of wall idB (at most
  // opts.tol, default LINK_TOL, apart) into one joint at endpoint A's
  // position (snapped and clamped). Joints already on either side merge.
  function link(layout, idA, endA, idB, endB, opts) {
    var ia = indexOf(layout, idA);
    var ib = indexOf(layout, idB);
    if (ia < 0 || ib < 0 || ia === ib || !okEnd(endA) || !okEnd(endB)) return null;
    var o = opts || {};
    var tol = fin(o.tol) && o.tol > 0 ? o.tol : LINK_TOL;
    var wa = layout.walls[ia];
    var wb = layout.walls[ib];
    var ax = wa['x' + endA];
    var az = wa['z' + endA];
    if (Math.hypot(ax - wb['x' + endB], az - wb['z' + endB]) > tol + 1e-9) return null;
    var ja = wa['j' + endA];
    var jb = wb['j' + endB];
    if (isJid(ja) && ja === jb) return null; // already one joint
    var jid = isJid(ja) ? ja : isJid(jb) ? jb : newJointId(layout);
    var walls = layout.walls.map(function (w, k) {
      var o2 = null;
      [1, 2].forEach(function (end) {
        var j = w['j' + end];
        var hit = (k === ia && end === endA) || (k === ib && end === endB) || (isJid(j) && (j === ja || j === jb));
        if (hit && j !== jid) {
          o2 = o2 || Object.assign({}, w);
          o2['j' + end] = jid;
        }
      });
      return o2 || w;
    });
    var c = ctx(opts);
    var p = c.pt(ax, az);
    return edited(Object.assign({}, layout, { walls: walls }), ia, [{ i: ia, end: endA, x: p.x, z: p.z }], c);
  }

  // Links each endpoint of wall id to every other wall endpoint within tol
  // (nearest first; links that would be rejected are skipped).
  // -> {layout, wallId, links} (links 0: the layout is returned as given), or
  // null for an unknown wall.
  function autoLink(layout, id, tol, opts) {
    if (indexOf(layout, id) < 0) return null;
    var t = fin(tol) && tol > 0 ? tol : LINK_TOL;
    var o = Object.assign({}, opts || {}, { tol: t });
    var cur = layout;
    var links = 0;
    [1, 2].forEach(function (end) {
      var me = cur.walls[indexOf(cur, id)];
      var cands = [];
      cur.walls.forEach(function (w) {
        if (w.id === id) return;
        [1, 2].forEach(function (e) {
          var d = Math.hypot(w['x' + e] - me['x' + end], w['z' + e] - me['z' + end]);
          if (d <= t + 1e-9) cands.push({ id: w.id, end: e, d: d });
        });
      });
      cands.sort(function (a, b) { return a.d - b.d; });
      cands.forEach(function (cd) {
        var r = link(cur, id, end, cd.id, cd.end, o);
        if (r) { cur = r.layout; links++; }
      });
    });
    return { layout: cur, wallId: id, links: links };
  }

  // Detaches both endpoints of wall id; joints left with one endpoint
  // dissolve. Nothing moves. null when the wall is unknown or not linked.
  function unlink(layout, id) {
    var i = indexOf(layout, id);
    if (i < 0) return null;
    var w = layout.walls[i];
    if (!isJid(w.j1) && !isJid(w.j2)) return null;
    var walls = layout.walls.slice();
    walls[i] = without(without(w, 'j1'), 'j2');
    dissolveSingles(walls, [w.j1, w.j2]);
    return { layout: Object.assign({}, layout, { walls: walls }), wallId: id };
  }

  // Every joint with 2+ endpoints: [{id, x, z, members}] (x, z of its first
  // endpoint in wall order; members coincide).
  function joints(layout) {
    var out = [];
    var at = Object.create(null);
    if (!layout || !Array.isArray(layout.walls)) return out;
    layout.walls.forEach(function (w) {
      [1, 2].forEach(function (end) {
        var jid = w['j' + end];
        if (!isJid(jid)) return;
        if (!at[jid]) { at[jid] = { id: jid, x: w['x' + end], z: w['z' + end], members: 0 }; out.push(at[jid]); }
        at[jid].members++;
      });
    });
    return out.filter(function (j) { return j.members >= 2; });
  }

  // Endpoints that could be linked: closer than tol (default LINK_TOL) to an
  // endpoint of another wall with which they share no joint. Points are
  // deduplicated (endpoints that coincide give one point): [{x, z}].
  function linkCandidates(layout, tol) {
    var t = fin(tol) && tol > 0 ? tol : LINK_TOL;
    var ends = [];
    if (!layout || !Array.isArray(layout.walls)) return [];
    layout.walls.forEach(function (w, k) {
      ends.push({ k: k, x: w.x1, z: w.z1, j: w.j1 }, { k: k, x: w.x2, z: w.z2, j: w.j2 });
    });
    var out = [];
    function addPt(e) {
      for (var i = 0; i < out.length; i++) if (Math.abs(out[i].x - e.x) < 1e-6 && Math.abs(out[i].z - e.z) < 1e-6) return;
      out.push({ x: e.x, z: e.z });
    }
    for (var a = 0; a < ends.length; a++) {
      for (var b = a + 1; b < ends.length; b++) {
        var p = ends[a];
        var q = ends[b];
        if (p.k === q.k || (isJid(p.j) && p.j === q.j)) continue;
        if (Math.hypot(p.x - q.x, p.z - q.z) <= t + 1e-9) { addPt(p); addPt(q); } // same test as link / autoLink
      }
    }
    return out;
  }

  // On-screen size of a joint node: hit = grab radius, r / cand = drawn
  // scale of the joint node / hollow candidate square (px). Fixed sizes on
  // long walls; on short ones (a phone at fit zoom: a 3.9 m wall is about
  // 20 px) capped to a quarter of the shortest adjacent wall, never under
  // JOINT_MIN_PX, so the middle of a wall stays free to pick.
  function jointSizePx(wallPx) {
    var hit = JOINT_HIT_PX;
    if (!(wallPx > 0)) hit = JOINT_MIN_PX;
    else hit = Math.max(JOINT_MIN_PX, Math.min(JOINT_HIT_PX, 0.25 * wallPx));
    var k = hit / JOINT_HIT_PX;
    return { hit: hit, r: JOINT_R_PX * k, cand: CAND_R_PX * k };
  }

  // On-screen size of an endpoint handle of the selected wall: the same cap
  // as a joint node (jointSizePx of the shortest wall at that endpoint), never
  // above HANDLE_HIT_PX / HANDLE_R_PX. On a phone at fit zoom (a 3.9 m wall
  // is about 20 px) both handles take 6 px each, so the middle of the wall
  // still drags the whole wall instead of stretching it.
  function handleSizePx(wallPx) {
    var hit = Math.min(HANDLE_HIT_PX, jointSizePx(wallPx).hit);
    return { hit: hit, r: HANDLE_R_PX * hit / HANDLE_HIT_PX };
  }

  // Length (m) of the shortest wall with an endpoint at (x, z) (within
  // 1e-6 m), or Infinity when none.
  function shortestWallAt(layout, x, z) {
    var best = Infinity;
    if (!layout || !Array.isArray(layout.walls)) return best;
    layout.walls.forEach(function (w) {
      var at = (Math.abs(w.x1 - x) < 1e-6 && Math.abs(w.z1 - z) < 1e-6) || (Math.abs(w.x2 - x) < 1e-6 && Math.abs(w.z2 - z) < 1e-6);
      if (at) best = Math.min(best, Math.hypot(w.x2 - w.x1, w.z2 - w.z1));
    });
    return best;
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

  var core = {
    move: move, stretch: stretch, rotate: rotate, remove: remove, add: add,
    link: link, autoLink: autoLink, unlink: unlink, jointMembers: jointMembers,
    joints: joints, linkCandidates: linkCandidates, LINK_TOL: LINK_TOL,
    jointSizePx: jointSizePx, handleSizePx: handleSizePx, shortestWallAt: shortestWallAt
  };
  // Overlay colours (hex): neutral greys, so only the boards carry colour.
  var OVERLAY_COLORS = {
    highlight: 0x262626, // dark band over the white panels and the grey floor
    stem: 0x262626,
    endpoint: 0xffffff,
    endpointRing: 0x1e1e1e,
    rotate: 0x1e1e1e,
    rotateRing: 0xffffff,
    joint: 0x2e2e2e, // joint node (meeting point): filled dark square...
    jointRing: 0xffffff, // ...in a white border, bigger than an endpoint handle
    candidate: 0x262626 // hollow square: endpoints that touch but are not linked
  };

  var API = { editorCore: core, OVERLAY_COLORS: OVERLAY_COLORS };

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser tool
  // ===========================================================================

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
    var drag = null; // {pointerId, kind:'move'|'e1'|'e2'|'rotate', id, startLayout, start:{x,z}, sx, sy, moved, angle0, joint (id of a grabbed joint node | null)}

    // ---- UI -------------------------------------------------------------
    var btnTool = toolbar && toolbar.querySelector('[data-tool="walls"]');
    var panel = document.getElementById('editor-panel');
    var btnAdd = document.getElementById('add-wall');
    var btnRot = document.getElementById('rotate-wall');
    var btnDel = document.getElementById('delete-wall');
    var snapBox = document.getElementById('snap-toggle');
    var btnLink = document.getElementById('link-wall');
    var btnUnlink = document.getElementById('unlink-wall');
    var wallStatus = document.getElementById('wall-status');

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
      if (btnLink) btnLink.disabled = !has;
      if (btnUnlink) btnUnlink.disabled = !has;
      if (snapBox) snapBox.checked = !!EC.state.snapOn;
    }
    function render() {
      if (typeof api.render === 'function') api.render();
    }
    function say(text) {
      if (wallStatus) wallStatus.textContent = text || '';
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

    // Joint nodes and hollow link candidates: their own group, shown with the
    // Pareti tool in top view (with or without a selection). The markers are
    // recreated whenever EC.state.layout is replaced; they share the
    // geometries and materials below, so a refresh only drops meshes.
    var jointGroup = new THREE.Group();
    jointGroup.name = 'jointOverlay';
    jointGroup.userData.kind = 'jointOverlay';
    jointGroup.visible = false;
    api.scene.add(jointGroup);
    var jointOuterMat = overlayMat(OVERLAY_COLORS.jointRing, 1);
    var jointInnerMat = overlayMat(OVERLAY_COLORS.joint, 1);
    var candMat = overlayMat(OVERLAY_COLORS.candidate, 1);
    var jointLayout = null;
    function refreshJointMarkers(layout) {
      jointGroup.clear();
      core.joints(layout).forEach(function (j) {
        var g = new THREE.Group();
        var outer = new THREE.Mesh(square, jointOuterMat);
        var inner = new THREE.Mesh(square, jointInnerMat);
        inner.scale.set(0.72, 1, 0.72);
        inner.position.y = 0.01;
        outer.renderOrder = 8;
        inner.renderOrder = 9;
        g.add(outer, inner);
        g.position.set(j.x, 0, j.z);
        g.userData = { kind: 'jointOverlay', marker: 'joint', jointId: j.id, members: j.members, wallLen: core.shortestWallAt(layout, j.x, j.z) };
        jointGroup.add(g);
      });
      core.linkCandidates(layout).forEach(function (p) {
        // Hollow square: four bars around an empty centre.
        var g = new THREE.Group();
        [[0, -0.75, 1.7, 0.2], [0, 0.75, 1.7, 0.2], [-0.75, 0, 0.2, 1.7], [0.75, 0, 0.2, 1.7]].forEach(function (b) {
          var bar = new THREE.Mesh(box, candMat);
          bar.position.set(b[0], 0, b[1]);
          bar.scale.set(b[2], 1, b[3]);
          bar.renderOrder = 7; // under the joint nodes it may surround
          g.add(bar);
        });
        g.position.set(p.x, 0, p.z);
        g.userData = { kind: 'jointOverlay', marker: 'candidate', wallLen: core.shortestWallAt(layout, p.x, p.z) };
        jointGroup.add(g);
      });
      jointGroup.traverse(function (o) { o.userData.kind = o.userData.kind || 'jointOverlay'; });
      jointLayout = layout;
    }
    function layoutJointMarkers(ppm) {
      if (jointLayout !== EC.state.layout) refreshJointMarkers(EC.state.layout);
      var y = C.wallHeight + 0.9; // under the selection handles (y + 1)
      jointGroup.children.forEach(function (g) {
        var sz = core.jointSizePx(g.userData.wallLen * ppm); // capped on short walls
        var k = (g.userData.marker === 'joint' ? sz.r : sz.cand) / ppm;
        g.position.y = y;
        g.scale.set(k, 0.01, k);
      });
      jointGroup.updateMatrixWorld(true);
    }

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
      jointGroup.visible = !!(active && inTop() && ppm > 0);
      if (jointGroup.visible) layoutJointMarkers(ppm);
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
      var layout = EC.state.layout;
      [[h1, hw.e1], [h2, hw.e2], [hr, hw.rotate]].forEach(function (p) {
        // End handles capped like the joint nodes; the rotate handle sits
        // off the wall and keeps its full size.
        var r = (p[0] === hr ? HANDLE_R_PX : handleSizePx(shortestWallAt(layout, p[1].x, p[1].z) * ppm).r) / ppm;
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
      say(''); // callers that report something do it after the commit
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
      linkWalls: function (idA, endA, idB, endB) { return commit(core.link(EC.state.layout, idA, endA, idB, endB, opts())); },
      unlinkWall: function (id) { return commit(core.unlink(EC.state.layout, id)); },
      autoLinkWall: function (id, tol) {
        var res = core.autoLink(EC.state.layout, id, tol === undefined ? core.LINK_TOL : tol, opts());
        if (!res || !res.links) return 0;
        commit(res);
        return res.links;
      },
      lastAddedId: null,
      select: select,
      isActive: function () { return active; },
      setActive: function (on) {
        active = !!on;
        if (active && editor.isCablesActive && editor.isCablesActive()) editor.setCablesActive(false); // tools exclude each other
        if (!active) { cancelDrag(); EC.state.selection = null; say(''); }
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
      },
      // Client px of every joint node [{id, x, y, members}] and of every hollow
      // candidate marker [{x, y}]; [] while the tool is off or not in top view.
      // hit: grab radius in px (capped by the shortest wall of the joint).
      jointScreenPositions: function () {
        var cam = EC.getActiveCamera();
        var ppm = pxPerM(cam);
        if (!active || !inTop() || !ppm) return [];
        var layout = EC.state.layout;
        return core.joints(layout).map(function (j) {
          var p = toClient(j, cam);
          return { id: j.id, x: p.x, y: p.y, members: j.members, hit: core.jointSizePx(core.shortestWallAt(layout, j.x, j.z) * ppm).hit };
        });
      },
      candidateScreenPositions: function () {
        var cam = EC.getActiveCamera();
        if (!active || !inTop() || !pxPerM(cam)) return [];
        return core.linkCandidates(EC.state.layout).map(function (p) { return toClient(p, cam); });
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
      var w = selectedWall();
      var ppm = pxPerM();
      var best = null;
      ['e1', 'e2', 'rotate'].forEach(function (k) {
        var d = Math.hypot(pos[k].x - clientX, pos[k].y - clientY);
        var hit = k === 'rotate' ? HANDLE_HIT_PX : handleSizePx(shortestWallAt(EC.state.layout, w['x' + k[1]], w['z' + k[1]]) * ppm).hit;
        if (d <= hit && (!best || d < best.d)) best = { d: d, kind: k };
      });
      return best && best.kind;
    }
    // Nearest joint node whose (capped) hit radius holds the point: {id,
    // wallId, end} of its first endpoint (dragging that endpoint moves the
    // whole joint), or null.
    function jointAt(clientX, clientY) {
      var best = null;
      editor.jointScreenPositions().forEach(function (j) {
        var d = Math.hypot(j.x - clientX, j.y - clientY);
        if (d <= j.hit && (!best || d < best.d)) best = { d: d, id: j.id };
      });
      if (!best) return null;
      var m = core.jointMembers(EC.state.layout, best.id)[0];
      return m ? { id: best.id, wallId: m.wallId, end: m.end } : null;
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
    // Same coordinates and joints for EVERY wall: a drag step that changes
    // nothing (the wall itself nor any wall pulled through a joint) is skipped.
    function sameWalls(la, lb) {
      if (!la || !lb || la.walls.length !== lb.walls.length) return false;
      for (var i = 0; i < la.walls.length; i++) {
        var a = la.walls[i];
        var b = lb.walls[i];
        if (a === b) continue;
        if (a.id !== b.id || a.x1 !== b.x1 || a.z1 !== b.z1 || a.x2 !== b.x2 || a.z2 !== b.z2 || a.j1 !== b.j1 || a.j2 !== b.j2) return false;
      }
      return true;
    }
    // After an endpoint (or joint) drag: when the dropped endpoint lies within
    // LINK_TOL of an endpoint of another wall it is not joined to yet, snap it
    // onto that endpoint (exactly, the target does not move) and link them.
    function dropLink(id, end) {
      var layout = EC.state.layout;
      var w = wallIn(layout, id);
      if (!w) return;
      var jid = w['j' + end];
      var px = w['x' + end];
      var pz = w['z' + end];
      var cands = [];
      layout.walls.forEach(function (o) {
        if (o.id === id) return;
        [1, 2].forEach(function (e) {
          if (jid && o['j' + e] === jid) return;
          var d = Math.hypot(o['x' + e] - px, o['z' + e] - pz);
          if (d <= core.LINK_TOL + 1e-9) cands.push({ id: o.id, end: e, d: d });
        });
      });
      cands.sort(function (a, b) { return a.d - b.d; });
      for (var i = 0; i < cands.length; i++) {
        var res = core.link(layout, cands[i].id, cands[i].end, id, end, { snapOn: false });
        if (res && commit(res)) {
          var j = wallIn(EC.state.layout, id)['j' + end];
          var n = core.jointMembers(EC.state.layout, j).length;
          say('Collegato a ' + cands[i].id + ": punto d'incontro di " + n + ' estremità');
          return;
        }
      }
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
      var joint = null;
      if (!kind && (joint = jointAt(e.clientX, e.clientY))) {
        // A joint node: drag its first endpoint, the joint follows.
        w = wallIn(EC.state.layout, joint.wallId);
        kind = joint.end === 1 ? 'e1' : 'e2';
      }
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
        wall: Object.assign({}, w), sx: e.clientX, sy: e.clientY, moved: false, joint: joint ? joint.id : null,
        angle0: Math.atan2(start.z - (w.z1 + w.z2) / 2, start.x - (w.x1 + w.x2) / 2)
      };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      canvas.style.cursor = kind === 'move' ? 'move' : 'crosshair';
      say('');
      swallow(e);
    }, true);

    window.addEventListener('pointermove', function (e) {
      if (!drag) {
        // Hover feedback only.
        if (e.target === canvas && active && inTop() && e.buttons === 0) {
          var over = handleAt(e.clientX, e.clientY) || (jointAt(e.clientX, e.clientY) ? 'joint' : null) ||
            (pickAt(e.clientX, e.clientY) ? 'move' : null);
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
      // A rejected step (degenerate, or a linked wall would collapse or leave
      // the hall) keeps the last valid layout; a step that leaves every wall
      // where it already is commits (and rebuilds) nothing.
      if (res && !sameWalls(res.layout, EC.state.layout)) commit(res);
    }, true);

    function pointerEnd(e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      var d = drag;
      cancelDrag();
      if (e.type === 'pointerup' && d.moved && (d.kind === 'e1' || d.kind === 'e2')) dropLink(d.id, d.kind === 'e1' ? 1 : 2);
      // A tap on a joint node or on an end handle (no drag) is never a dead input:
      // select the wall under the pointer, else the dragged wall.
      if (e.type === 'pointerup' && !d.moved && (d.joint || d.kind === 'e1' || d.kind === 'e2')) {
        var pick = pickAt(e.clientX, e.clientY);
        select(pick ? pick.wallId : d.id);
      }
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
    if (btnLink) btnLink.addEventListener('click', function () {
      var w = selectedWall();
      if (!w) return;
      var n = editor.autoLinkWall(w.id);
      say(n === 1 ? 'Collegato 1 punto' : n > 1 ? 'Collegati ' + n + ' punti' : 'Nessun muro vicino da collegare');
    });
    if (btnUnlink) btnUnlink.addEventListener('click', function () {
      var w = selectedWall();
      if (!w) return;
      say(editor.unlinkWall(w.id) ? 'Parete scollegata' : 'La parete non è collegata');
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
