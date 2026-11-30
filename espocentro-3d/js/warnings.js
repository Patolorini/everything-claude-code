/*
 * Espocentro Padiglione A - clearance warnings (panel + red markers).
 *
 * Pure part (Node and browser):
 *   formatMetres(v, decimals?) -> '1,2' / '0,85' (decimal comma). Without
 *     decimals the value is rounded to 2 decimals and trailing zeros dropped;
 *     with decimals it is padded (formatMetres(0.5, 2) -> '0,50').
 *   displayWarnings(walls, exits, minGap) -> DisplayWarning[]:
 *     {kind:'exit', exitId, label, x, z, value}   one per blocked exit (a wall
 *       closer than minGap to the opening), CONFIG order; label is exit.label
 *       (the id when missing);
 *     {kind:'gap', standIds:[a, b], x, z, value}  one per stand PAIR closer
 *       than minGap: clearanceWarnings reports one per wall pair, so it is run
 *       once per pair of stands (walls grouped by wall.standId) and the
 *       smallest value is kept, with its marker position. standIds are
 *       sorted; gaps are sorted by value, then by standIds.
 *     Built on geometry.clearanceWarnings; inputs are never mutated.
 *   powerWarnings(layout) -> [{kind:'unpowered', boardId, blocking:false}]: one
 *     per stand board that is not powered (power.js computePower), layout
 *     order. Informational: no marker, not counted, never blocking.
 *   warningText(w, minGap) -> 'Uscita bloccata: uscita sinistra in alto' |
 *     'Passaggio < 1,2 m: 0,85 m tra s3 e s4' | 'Quadretto non alimentato: s1-b1'.
 *
 * Browser part, EC.initWarnings() (once only; after EC.createScene):
 *   EC.refreshWarnings(): recomputes displayWarnings(EC.state.layout.walls,
 *   CONFIG.exits, CONFIG.minGap), replaces the red markers in the scene group
 *   'warningsOverlay' (outside root.stands; old geometries/materials are
 *   disposed) and the lines of #warnings-list (textContent only, exit id
 *   in the title attribute; "Nessun
 *   avviso" when there is neither a blocking nor an informational line; the
 *   powerWarnings lines come last with class 'info', neutral colour, and
 *   are not counted in #warnings-count; the return value is the blocking
 *   list only), renders once, then calls EC.refreshCables() (power.js: the
 *   "Cavi" lists) and EC.onLayoutChanged() when defined (files.js: debounced
 *   autosave). Editors, load and reset call it after every layout change.
 *   Markers: a red disc on the floor (read from above) and a red beacon above
 *   the 2.5 m wall tops (read in the walk view). Warnings never block edits.
 *
 * Classic script with a UMD tail; load after geometry.js.
 */
(function () {
  'use strict';

  function deps() {
    if (typeof module !== 'undefined') return { clearanceWarnings: require('./geometry.js').clearanceWarnings, computePower: require('./power.js').computePower };
    var EC = window.EC;
    return { clearanceWarnings: EC.clearanceWarnings, computePower: EC.powerCore && EC.powerCore.computePower };
  }

  function formatMetres(v, decimals) {
    var t = decimals === undefined ? String(Math.round(v * 100) / 100) : v.toFixed(decimals);
    return t.replace('.', ',');
  }

  function byId(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function displayWarnings(walls, exits, minGap) {
    var clearance = deps().clearanceWarnings;
    walls = walls || [];
    var out = [];
    (exits || []).forEach(function (ex) {
      clearance(walls, [ex], minGap).forEach(function (w) {
        if (w.kind === 'exit') out.push({ kind: 'exit', exitId: ex.id, label: ex.label || ex.id, x: w.x, z: w.z, value: w.value });
      });
    });

    var groups = Object.create(null);
    var ids = [];
    walls.forEach(function (w) {
      if (!groups[w.standId]) {
        groups[w.standId] = [];
        ids.push(w.standId);
      }
      groups[w.standId].push(w);
    });
    ids.sort(byId);
    var gaps = [];
    for (var i = 0; i < ids.length; i++) {
      for (var j = i + 1; j < ids.length; j++) {
        var best = null;
        clearance(groups[ids[i]].concat(groups[ids[j]]), [], minGap).forEach(function (w) {
          if (w.kind === 'gap' && (!best || w.value < best.value)) best = w;
        });
        if (best) gaps.push({ kind: 'gap', standIds: [ids[i], ids[j]], x: best.x, z: best.z, value: best.value });
      }
    }
    gaps.sort(function (a, b) {
      return a.value - b.value || byId(a.standIds[0], b.standIds[0]) || byId(a.standIds[1], b.standIds[1]);
    });
    return out.concat(gaps);
  }

  // Informational: every stand board that no cable chain feeds from a main board.
  function powerWarnings(layout) {
    var compute = deps().computePower;
    var boards = (layout && layout.boards) || [];
    if (typeof compute !== 'function' || !boards.length) return [];
    var on = Object.create(null); // ids such as 'toString' are plain keys
    compute(layout).powered.forEach(function (id) { on[id] = true; });
    return boards.filter(function (b) { return b.kind !== 'main' && !on[b.id]; }).map(function (b) {
      return { kind: 'unpowered', boardId: b.id, blocking: false };
    });
  }

  function warningText(w, minGap) {
    if (w.kind === 'unpowered') return 'Quadretto non alimentato: ' + w.boardId;
    if (w.kind === 'exit') return 'Uscita bloccata: ' + (w.label || w.exitId);
    return 'Passaggio < ' + formatMetres(minGap) + ' m: ' + formatMetres(w.value, 2) + ' m tra ' +
      w.standIds[0] + ' e ' + w.standIds[1];
  }

  var API = { formatMetres: formatMetres, displayWarnings: displayWarnings, warningText: warningText, powerWarnings: powerWarnings };

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser: markers + panel
  // ===========================================================================

  var RED = 0xe02020;

  function initWarnings() {
    var EC = window.EC;
    if (EC.refreshWarnings) return EC.refreshWarnings; // once only
    var THREE = window.THREE;
    var api = EC.api;
    var C = EC.CONFIG;
    var list = document.getElementById('warnings-list');
    var count = document.getElementById('warnings-count');

    var overlay = new THREE.Group();
    overlay.name = 'warningsOverlay';
    overlay.userData.kind = 'warningsOverlay';
    api.scene.add(overlay);

    function clear() {
      overlay.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      overlay.clear();
    }

    function marker(w) {
      var g = new THREE.Group();
      g.position.set(w.x, 0, w.z);
      g.userData = { kind: 'warningMarker', warningKind: w.kind };
      // Translucent floor disc, read from above.
      var disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 0.9, 0.02, 32),
        new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.55, depthWrite: false })
      );
      disc.position.y = 0.02;
      disc.renderOrder = 5;
      // Pole + cone beacon above the wall tops, visible while walking.
      var pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, C.wallHeight + 0.6, 8),
        new THREE.MeshBasicMaterial({ color: RED })
      );
      pole.position.y = (C.wallHeight + 0.6) / 2;
      var cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.35, 0.7, 16),
        new THREE.MeshBasicMaterial({ color: RED })
      );
      cone.rotation.x = Math.PI; // point down at the problem
      cone.position.y = C.wallHeight + 0.95;
      g.add(disc, pole, cone);
      return g;
    }

    function refreshWarnings() {
      var warnings = displayWarnings(EC.state.layout.walls, C.exits, C.minGap);
      var info = powerWarnings(EC.state.layout);
      clear();
      warnings.forEach(function (w) { overlay.add(marker(w)); });
      if (list) {
        while (list.firstChild) list.removeChild(list.firstChild);
        if (!warnings.length && !info.length) {
          var none = document.createElement('li');
          none.className = 'none';
          none.textContent = 'Nessun avviso';
          list.appendChild(none);
        }
        warnings.forEach(function (w) {
          var li = document.createElement('li');
          li.textContent = warningText(w, C.minGap);
          if (w.kind === 'exit') li.title = w.exitId;
          list.appendChild(li);
        });
        info.forEach(function (w) {
          var li = document.createElement('li');
          li.className = 'info'; // neutral: not a blocking warning, no marker
          li.textContent = warningText(w, C.minGap);
          list.appendChild(li);
        });
      }
      if (count) count.textContent = String(warnings.length);
      if (typeof api.render === 'function') api.render();
      if (typeof EC.refreshCables === 'function') EC.refreshCables(); // power.js: "Cavi" lists
      if (typeof EC.onLayoutChanged === 'function') EC.onLayoutChanged();
      return warnings;
    }

    EC.refreshWarnings = refreshWarnings;
    return refreshWarnings;
  }

  API.initWarnings = initWarnings;
  window.EC = Object.assign(window.EC || {}, API);
})();
