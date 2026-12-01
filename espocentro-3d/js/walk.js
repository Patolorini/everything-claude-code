/*
 * Espocentro Padiglione A - navigation: walk mode and top view.
 *
 * Pure part (Node and browser):
 * - moveWithCollision(pos:{x,z}, delta:{x,z}, walls, hall, radius = 0.3) -> {x,z}
 *   The player is a circle of `radius` on the floor plan; walls are segments
 *   (Wall = {x1,z1,x2,z2}, see config.js). The move is split into sub-steps
 *   no longer than radius/2, so a large delta cannot tunnel through a thin
 *   wall. Each sub-step is pushed out of every wall along the normal from the
 *   closest point (which keeps the component parallel to the wall: sliding,
 *   with rounded caps at wall ends) and clamped to the hall interior
 *   [radius, length - radius] x [radius, width - radius]. If a sub-step cannot
 *   be resolved (tight corner) the player stops there. A start position that
 *   is already closer than `radius` to a wall or the hall edge never jumps:
 *   for that wall the allowed distance is the starting distance, so the
 *   player can slide along or move away but not get closer. Inputs are never
 *   mutated; non-finite deltas are ignored. No DOM, no THREE.
 * - fixedObstacles(CONFIG) -> [Wall-like segments]: the four sides of the bar
 *   counter, the only fixed obstacle inside the hall.
 *
 * Browser part:
 * - EC.initNavigation(canvas, toolbar): installs the controls and sets
 *   EC.setMode('walk'|'top'), EC.mode, EC.getActiveCamera() and
 *   EC.nav = {walkSupported, topCamera, start, isLocked(), loopRunning()}.
 *   A second call returns the existing EC.nav without adding listeners.
 *   Every mode change dispatches window event 'ec:modechange' {detail:{mode}}.
 *   It replaces EC.api.render so every render (EC.rebuild included) draws
 *   the active camera.
 * - walk: EC.api.camera (perspective) at eye height 1.7 m. The first entry
 *   starts just inside exit-left-2 (x = 66, z = 1: the plan-bottom-left exit)
 *   facing +Z into the hall;
 *   later entries resume where the walker left. Click on the view (or the
 *   "Cammina" button) to take pointer lock; WASD / arrows move at 3 m/s
 *   (Shift: 6 m/s), the mouse looks around, Esc releases. Losing pointer
 *   lock, blur or a hidden tab clears every held key. Collides with the stand
 *   walls in EC.state.layout plus fixedObstacles(CONFIG) (the bar counter;
 *   the WCs are doors in the perimeter wall, not blocks), exposed as
 *   EC.nav.obstacles().
 * - top: an orthographic camera looking straight down (X to the right, the
 *   z = 0 wall at the top), fitted to the hall. Drag pans, the wheel and a
 *   two-finger pinch zoom around the pointer; pointer events with
 *   touch-action: none, so mouse, pen and touch all work. Ceiling, beams and
 *   light strips are hidden in top view.
 * - One requestAnimationFrame loop at most: it runs only while walking with
 *   pointer lock; the top view renders on demand.
 *
 * Classic script with a UMD tail; load after scene.js and stands.js.
 */
(function () {
  'use strict';

  var DEFAULT_RADIUS = 0.3;
  var EPS = 1e-9;
  var MAX_PUSH_ITER = 4;

  function closestOnSegment(p, w) {
    var dx = w.x2 - w.x1;
    var dz = w.z2 - w.z1;
    var len2 = dx * dx + dz * dz;
    var t = 0;
    if (len2 > 1e-12) t = Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.z - w.z1) * dz) / len2));
    return { x: w.x1 + t * dx, z: w.z1 + t * dz };
  }

  function distTo(p, w) {
    var c = closestOnSegment(p, w);
    return Math.hypot(p.x - c.x, p.z - c.z);
  }

  // Unit vector pointing from wall w towards p, defined even when p is on w.
  function pushNormal(p, c, w, from) {
    var dx = p.x - c.x;
    var dz = p.z - c.z;
    var d = Math.hypot(dx, dz);
    if (d > 1e-12) return { x: dx / d, z: dz / d };
    var sx = w.x2 - w.x1;
    var sz = w.z2 - w.z1;
    var sl = Math.hypot(sx, sz);
    var n = sl > 1e-12 ? { x: -sz / sl, z: sx / sl } : { x: 1, z: 0 };
    // Prefer the side the sub-step started from.
    if ((from.x - c.x) * n.x + (from.z - c.z) * n.z < 0) { n.x = -n.x; n.z = -n.z; }
    return n;
  }

  // Hall bounds for a sub-step starting at `from`: never pull an out-of-margin
  // start inward, never let it go further out.
  function hallBounds(from, hall, r) {
    if (!hall) return null;
    return {
      x0: Math.max(0, Math.min(r, from.x)),
      x1: Math.min(hall.length, Math.max(hall.length - r, from.x)),
      z0: Math.max(0, Math.min(r, from.z)),
      z1: Math.min(hall.width, Math.max(hall.width - r, from.z))
    };
  }

  function clampTo(p, b) {
    if (!b) return;
    p.x = Math.max(b.x0, Math.min(b.x1, p.x));
    p.z = Math.max(b.z0, Math.min(b.z1, p.z));
  }

  function moveWithCollision(pos, delta, walls, hall, radius) {
    var r = typeof radius === 'number' && radius > 0 ? radius : DEFAULT_RADIUS;
    var p = { x: pos.x, z: pos.z };
    if (!delta || !Number.isFinite(delta.x) || !Number.isFinite(delta.z)) return p;
    var list = (walls || []).filter(function (w) {
      return w && [w.x1, w.z1, w.x2, w.z2].every(Number.isFinite);
    });

    var dx = delta.x;
    var dz = delta.z;
    var len = Math.hypot(dx, dz);
    if (len === 0) return p;
    // Nothing inside the hall is further away than its diagonal.
    var maxLen = hall ? Math.hypot(hall.length, hall.width) + 1 : len;
    if (len > maxLen) { dx *= maxLen / len; dz *= maxLen / len; len = maxLen; }
    var steps = Math.max(1, Math.ceil(len / (r * 0.5)));
    var sx = dx / steps;
    var sz = dz / steps;

    for (var s = 0; s < steps; s++) {
      var from = { x: p.x, z: p.z };
      var targets = list.map(function (w) { return Math.min(r, distTo(from, w)); });
      var bounds = hallBounds(from, hall, r);
      var c = { x: from.x + sx, z: from.z + sz };
      for (var it = 0; it < MAX_PUSH_ITER; it++) {
        clampTo(c, bounds);
        var moved = false;
        for (var i = 0; i < list.length; i++) {
          var w = list[i];
          var q = closestOnSegment(c, w);
          var d = Math.hypot(c.x - q.x, c.z - q.z);
          if (d < targets[i]) {
            var n = pushNormal(c, q, w, from);
            var to = targets[i] === r ? r + EPS : targets[i];
            c.x = q.x + n.x * to;
            c.z = q.z + n.z * to;
            moved = true;
          }
        }
        if (!moved) break;
      }
      clampTo(c, bounds);
      var ok = Number.isFinite(c.x) && Number.isFinite(c.z) && list.every(function (w, k) {
        return distTo(c, w) >= targets[k] - 1e-7;
      });
      if (!ok) break; // wedged: stay at the last valid sub-step
      p = c;
    }
    return p;
  }

  // Rectangle (centre x, z; w along X, d along Z) as four wall segments.
  function boxSegments(x, z, w, d) {
    var a = [x - w / 2, z - d / 2];
    var b = [x + w / 2, z - d / 2];
    var c = [x + w / 2, z + d / 2];
    var e = [x - w / 2, z + d / 2];
    return [[a, b], [b, c], [c, e], [e, a]].map(function (s) {
      return { x1: s[0][0], z1: s[0][1], x2: s[1][0], z2: s[1][1] };
    });
  }

  // Static obstacles for the walker: the bar counter only. The WCs are doors
  // in the perimeter wall (scene.js), so nothing stands in the hall there.
  function fixedObstacles(C) {
    return boxSegments(C.bar.x, C.bar.z, C.bar.w, C.bar.d);
  }

  var API = { moveWithCollision: moveWithCollision, fixedObstacles: fixedObstacles };

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser controls
  // ===========================================================================

  var EYE_H = 1.7;
  var WALK_SPEED = 3; // m/s
  var RUN_FACTOR = 2; // Shift
  var LOOK_SENS = 0.0022; // rad per pixel
  var MAX_PITCH = Math.PI / 2 - 0.05;
  var MAX_LOOK_JUMP = 300; // px in one mousemove; larger is a lock/recentre artefact
  var START = { x: 66, z: 1, yaw: Math.PI, pitch: 0 }; // just inside exit-left-2 (plan bottom-left), facing +Z
  var TOP_HIDDEN = ['ceiling', 'beam', 'lightStrip'];
  var KEYMAP = {
    KeyW: 'f', ArrowUp: 'f',
    KeyS: 'b', ArrowDown: 'b',
    KeyA: 'l', ArrowLeft: 'l',
    KeyD: 'r', ArrowRight: 'r',
    ShiftLeft: 'run', ShiftRight: 'run'
  };

  function initNavigation(canvas, toolbar) {
    if (window.EC.nav) return window.EC.nav; // once only: never register the listeners twice
    var THREE = window.THREE;
    var EC = window.EC;
    var api = EC.api;
    var C = EC.CONFIG;
    var hall = C.hall;
    var walkCam = api.camera;
    walkCam.rotation.order = 'YXZ';

    // Static obstacles: the bar counter (CONFIG footprint as in scene.js).
    var fixed = fixedObstacles(C);

    // ---- top camera -----------------------------------------------------
    var topCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    topCam.up.set(0, 0, -1); // screen: +X to the right, z = 0 wall at the top
    var top = { cx: hall.length / 2, cz: hall.width / 2, zoom: 1, fit: 1 }; // zoom in px per metre

    function viewSize() {
      return {
        w: canvas.clientWidth || window.innerWidth,
        h: canvas.clientHeight || window.innerHeight
      };
    }
    function fitZoom() {
      var s = viewSize();
      return Math.min(s.w / (hall.length + 4), s.h / (hall.width + 4));
    }
    function clampTop() {
      top.zoom = Math.max(top.fit * 0.5, Math.min(top.fit * 30, top.zoom));
      top.cx = Math.max(-5, Math.min(hall.length + 5, top.cx));
      top.cz = Math.max(-5, Math.min(hall.width + 5, top.cz));
    }
    function updateTopCam() {
      var s = viewSize();
      clampTop();
      var hw = s.w / 2 / top.zoom;
      var hh = s.h / 2 / top.zoom;
      topCam.left = -hw;
      topCam.right = hw;
      topCam.top = hh;
      topCam.bottom = -hh;
      topCam.position.set(top.cx, 60, top.cz);
      topCam.lookAt(top.cx, 0, top.cz);
      topCam.updateProjectionMatrix();
    }
    function resetTop() {
      top.fit = fitZoom();
      top.zoom = top.fit;
      top.cx = hall.length / 2;
      top.cz = hall.width / 2;
      updateTopCam();
    }
    resetTop();

    // ---- state ----------------------------------------------------------
    var mode = null;
    var walker = null; // {x, z, yaw, pitch}; null until the first walk entry
    var keys = {};
    var rafId = 0;
    var lastT = 0;
    var skipLook = false; // Chromium reports a cursor-recentring jump right after locking

    function active() {
      return mode === 'top' ? topCam : walkCam;
    }
    function render() {
      api.renderer.render(api.scene, active());
    }
    api.render = render; // EC.rebuild and later tools render the active camera

    function isLocked() {
      return document.pointerLockElement === canvas;
    }
    var hasFinePointer = !window.matchMedia || window.matchMedia('(any-pointer: fine)').matches;
    var walkSupported = typeof canvas.requestPointerLock === 'function' && 'pointerLockElement' in document && hasFinePointer;

    // ---- toolbar --------------------------------------------------------
    var btnWalk = toolbar && toolbar.querySelector('[data-mode="walk"]');
    var btnTop = toolbar && toolbar.querySelector('[data-mode="top"]');
    var hint = document.getElementById('walk-hint');
    if (btnWalk && !walkSupported) {
      btnWalk.disabled = true;
      btnWalk.title = 'La camminata richiede mouse e tastiera';
    }
    function syncUi() {
      [btnWalk, btnTop].forEach(function (b) {
        if (!b) return;
        var on = b.getAttribute('data-mode') === mode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (hint) hint.hidden = !(mode === 'walk' && walkSupported && !isLocked());
      canvas.style.cursor = mode === 'top' ? 'grab' : (isLocked() ? 'none' : 'pointer');
    }

    // ---- render loop (walk only) ----------------------------------------
    function startLoop() {
      if (rafId) return;
      lastT = performance.now();
      rafId = requestAnimationFrame(tick);
    }
    function stopLoop() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    }
    function tick(t) {
      rafId = 0;
      if (mode !== 'walk' || !isLocked()) return;
      var dt = Math.min(0.1, Math.max(0, (t - lastT) / 1000));
      lastT = t;
      stepWalk(dt);
      render();
      rafId = requestAnimationFrame(tick);
    }

    function applyWalker() {
      walkCam.position.set(walker.x, EYE_H, walker.z);
      walkCam.rotation.set(walker.pitch, walker.yaw, 0, 'YXZ');
      walkCam.updateMatrixWorld();
    }

    function stepWalk(dt) {
      var f = (keys.f ? 1 : 0) - (keys.b ? 1 : 0);
      var s = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
      if (!f && !s) return;
      var n = Math.hypot(f, s);
      var dist = WALK_SPEED * (keys.run ? RUN_FACTOR : 1) * dt / n;
      var sin = Math.sin(walker.yaw);
      var cos = Math.cos(walker.yaw);
      // Camera forward is (-sin yaw, -cos yaw); right is (cos yaw, -sin yaw).
      var delta = { x: (-sin * f + cos * s) * dist, z: (-cos * f - sin * s) * dist };
      var walls = (EC.state && EC.state.layout ? EC.state.layout.walls : []).concat(fixed);
      var p = moveWithCollision({ x: walker.x, z: walker.z }, delta, walls, hall, DEFAULT_RADIUS);
      walker.x = p.x;
      walker.z = p.z;
      applyWalker();
    }

    function clearKeys() {
      keys = {};
    }

    function requestLock() {
      if (!walkSupported || isLocked()) return;
      try {
        var r = canvas.requestPointerLock();
        if (r && typeof r.catch === 'function') r.catch(function () {});
      } catch (e) { /* not allowed now; the hint stays visible */ }
    }

    // ---- modes ----------------------------------------------------------
    function setTopVisibility(visible) {
      api.root.hall.traverse(function (o) {
        if (TOP_HIDDEN.indexOf(o.userData.kind) !== -1) o.visible = visible;
      });
    }

    function setMode(next) {
      if (next !== 'walk' && next !== 'top') throw new Error("EC.setMode: expected 'walk' or 'top', got " + next);
      clearKeys();
      stopLoop();
      endDrag();
      if (next === 'top' && isLocked()) document.exitPointerLock();
      mode = next;
      EC.mode = mode;
      if (mode === 'walk') {
        if (!walker) walker = { x: START.x, z: START.z, yaw: START.yaw, pitch: START.pitch };
        applyWalker();
        setTopVisibility(true);
        if (isLocked()) startLoop();
      } else {
        updateTopCam();
        setTopVisibility(false);
      }
      syncUi();
      render(); // synchronous, so the new view is on screen immediately
      window.dispatchEvent(new CustomEvent('ec:modechange', { detail: { mode: mode } }));
      return mode;
    }

    // ---- walk input -----------------------------------------------------
    document.addEventListener('pointerlockchange', function () {
      clearKeys();
      skipLook = isLocked();
      if (isLocked() && mode === 'walk') startLoop();
      else stopLoop();
      syncUi();
    });
    document.addEventListener('pointerlockerror', function () { clearKeys(); syncUi(); });
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', function () { if (document.hidden) clearKeys(); });

    document.addEventListener('keydown', function (e) {
      if (mode !== 'walk' || !isLocked()) return;
      var k = KEYMAP[e.code];
      if (!k) return;
      keys[k] = true;
      e.preventDefault();
    });
    document.addEventListener('keyup', function (e) {
      var k = KEYMAP[e.code];
      if (k) delete keys[k];
    });
    document.addEventListener('mousemove', function (e) {
      if (mode !== 'walk' || !isLocked() || !walker) return;
      var mx = e.movementX || 0;
      var my = e.movementY || 0;
      if (skipLook) { skipLook = false; return; }
      if (Math.abs(mx) > MAX_LOOK_JUMP || Math.abs(my) > MAX_LOOK_JUMP) return; // spurious jump
      walker.yaw -= mx * LOOK_SENS;
      walker.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, walker.pitch - my * LOOK_SENS));
      applyWalker();
    });

    // ---- top input: pan (drag), zoom (wheel / pinch) --------------------
    var pointers = new Map(); // pointerId -> {x, y}
    var pinch = null; // {dist, zoom}

    function endDrag() {
      pointers.clear();
      pinch = null;
    }
    function localXY(e) {
      var rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    // World (x, z) under a canvas pixel in top view.
    function worldAt(px, py) {
      var s = viewSize();
      return { x: top.cx + (px - s.w / 2) / top.zoom, z: top.cz + (py - s.h / 2) / top.zoom };
    }
    // Change zoom keeping the world point under (px, py) fixed.
    function zoomAt(px, py, zoom) {
      var before = worldAt(px, py);
      top.zoom = zoom;
      clampTop();
      var after = worldAt(px, py);
      top.cx += before.x - after.x;
      top.cz += before.z - after.z;
      updateTopCam();
      render();
    }
    function pinchInfo() {
      var pts = Array.from(pointers.values());
      return {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
      };
    }

    canvas.addEventListener('pointerdown', function (e) {
      if (mode === 'walk') {
        if (e.pointerType === 'mouse' && e.button === 0) requestLock();
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      pointers.set(e.pointerId, localXY(e));
      if (pointers.size === 2) {
        var info = pinchInfo();
        pinch = { dist: Math.max(1, info.dist), zoom: top.zoom };
      }
      canvas.style.cursor = 'grabbing';
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (mode !== 'top' || !pointers.has(e.pointerId)) return;
      var prev = pointers.get(e.pointerId);
      var cur = localXY(e);
      if (pointers.size >= 2 && pinch) {
        var before = pinchInfo();
        pointers.set(e.pointerId, cur);
        var after = pinchInfo();
        // Pan with the midpoint, then zoom around it.
        top.cx -= (after.mid.x - before.mid.x) / top.zoom;
        top.cz -= (after.mid.y - before.mid.y) / top.zoom;
        zoomAt(after.mid.x, after.mid.y, pinch.zoom * (after.dist / pinch.dist));
      } else if (pointers.size === 1) {
        pointers.set(e.pointerId, cur);
        top.cx -= (cur.x - prev.x) / top.zoom;
        top.cz -= (cur.y - prev.y) / top.zoom;
        updateTopCam();
        render();
      }
      e.preventDefault();
    });
    function pointerEnd(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (mode === 'top') canvas.style.cursor = pointers.size ? 'grabbing' : 'grab';
    }
    canvas.addEventListener('pointerup', pointerEnd);
    canvas.addEventListener('pointercancel', pointerEnd);
    canvas.addEventListener('lostpointercapture', pointerEnd);
    canvas.addEventListener('wheel', function (e) {
      if (mode !== 'top') return;
      e.preventDefault();
      var p = localXY(e);
      var scale = e.deltaMode === 1 ? 0.05 : 0.0015; // lines vs pixels
      zoomAt(p.x, p.y, top.zoom * Math.exp(-e.deltaY * scale));
    }, { passive: false });

    // ---- resize ---------------------------------------------------------
    // scene.js resizes the renderer and the perspective camera first; this
    // listener is added later, so it re-fits the top camera and draws last.
    window.addEventListener('resize', function () {
      var ratio = top.zoom / top.fit;
      top.fit = fitZoom();
      top.zoom = top.fit * ratio;
      updateTopCam();
      render();
    });

    if (btnWalk) btnWalk.addEventListener('click', function () {
      setMode('walk');
      requestLock(); // a click is a user gesture, so the lock can be taken now
    });
    if (btnTop) btnTop.addEventListener('click', function () {
      if (mode === 'top') resetTop();
      setMode('top');
    });

    EC.setMode = setMode;
    EC.getActiveCamera = active;
    EC.nav = {
      walkSupported: walkSupported,
      topCamera: topCam,
      start: { x: START.x, z: START.z, yaw: START.yaw },
      isLocked: isLocked,
      loopRunning: function () { return rafId !== 0; },
      obstacles: function () { return fixed.map(function (w) { return Object.assign({}, w); }); }
    };
    return EC.nav;
  }

  API.initNavigation = initNavigation;
  window.EC = Object.assign(window.EC || {}, API);
})();
