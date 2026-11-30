/*
 * Espocentro Padiglione A - stands (wall panels), cable rods and lanterns.
 *
 * COLORS: the hex colours used here (exported for tests/palette.test.js).
 * EC.createState() -> {layout, snapOn, selection}: a fresh app state on the
 *   initial layout (snapOn true, selection null). The boot script stores it in
 *   EC.state; later tools mutate EC.state.layout and then call EC.rebuild().
 * EC.rebuild(): reads EC.state.layout and EC.api.root at call time, disposes
 *   and clears root.stands, root.rods and root.boards, then recreates:
 *   - one white panel per Wall (CONFIG.wallHeight high, PANEL_T thick, centred
 *     on the segment), userData {kind:'standWall', wallId, standId};
 *   - one cylinder (radius ROD_R = 0.03) per linkRods() rod, its centre at
 *     y = CONFIG.wallHeight + ROD_R so it rests on the wall tops,
 *     userData {kind:'rod', fromStandId, toStandId};
 *   - decorative lanterns (alternating dark grey / white) on each wall top, one group per
 *     lantern, userData {kind:'lantern', standId} (parts are untagged);
 *   - one box (w x h x d, standing on the floor, rotation.y = rot) per Board
 *     in root.boards, main boards blue and stand boards orange (the only
 *     coloured objects besides the warning markers; see COLORS),
 *     userData {kind:'board', boardId, boardKind, standId}.
 *   Geometries, materials and textures are created per rebuild and disposed on
 *   the next one, so repeated calls do not leak. Renders once at the end.
 *
 * Needs window.THREE (r149), EC.CONFIG, EC.initialLayout, EC.linkRods at call
 * time. Classic script with a UMD tail; load after scene.js.
 */
(function () {
  'use strict';

  var PANEL_T = 0.05; // wall panel thickness
  var ROD_R = 0.03; // rod radius: thick enough to read from the walk view
  var LANTERN_R = 0.16;
  // Hex colours. Everything structural is a neutral grey; only the boards
  // are coloured (tests/palette.test.js).
  var COLORS = {
    standWall: 0xf5f5f5,
    rod: 0x3a3a3a,
    lanternDark: 0x4a4a4a,
    lanternDarkEmissive: 0x141414,
    lanternLight: 0xf4f4f4,
    lanternLightEmissive: 0x484848,
    lanternCap: 0x222222,
    mainBoard: 0x1450e6, // main (hall) boards: saturated blue
    standBoard: 0xe8590c // stand boards: saturated orange (stays orange under the top light)
  };

  function ec() {
    return typeof module !== 'undefined' ? null : window.EC;
  }

  function createState() {
    return { layout: ec().initialLayout(), snapOn: true, selection: null };
  }

  // Dispose every geometry / material / texture under group, then empty it.
  function clearGroup(group) {
    var geos = new Set();
    var mats = new Set();
    group.traverse(function (o) {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { mats.add(m); });
    });
    geos.forEach(function (g) { g.dispose(); });
    mats.forEach(function (m) {
      if (m.map) m.map.dispose();
      m.dispose();
    });
    group.clear();
  }

  function rebuild() {
    var THREE = window.THREE;
    var EC = ec();
    var C = EC.CONFIG;
    var root = EC.api.root;
    var layout = EC.state.layout;
    var H = C.wallHeight;

    clearGroup(root.stands);
    clearGroup(root.rods);
    clearGroup(root.boards);

    var wallMat = new THREE.MeshLambertMaterial({ color: COLORS.standWall });
    var rodMat = new THREE.MeshLambertMaterial({ color: COLORS.rod });
    var lanternMats = [
      new THREE.MeshLambertMaterial({ color: COLORS.lanternDark, emissive: COLORS.lanternDarkEmissive }),
      new THREE.MeshLambertMaterial({ color: COLORS.lanternLight, emissive: COLORS.lanternLightEmissive })
    ];
    var capMat = new THREE.MeshLambertMaterial({ color: COLORS.lanternCap });
    var lanternGeo = new THREE.SphereGeometry(LANTERN_R, 16, 12);
    var capGeo = new THREE.CylinderGeometry(LANTERN_R * 0.45, LANTERN_R * 0.45, 0.04, 12);

    // ---- wall panels ----------------------------------------------------
    var lanternIndex = 0;
    layout.walls.forEach(function (w) {
      var dx = w.x2 - w.x1;
      var dz = w.z2 - w.z1;
      var len = Math.hypot(dx, dz);
      // + PANEL_T so panels meeting at a corner close the joint.
      var panel = new THREE.Mesh(new THREE.BoxGeometry(len + PANEL_T, H, PANEL_T), wallMat);
      panel.position.set((w.x1 + w.x2) / 2, H / 2, (w.z1 + w.z2) / 2);
      panel.rotation.y = -Math.atan2(dz, dx);
      panel.userData = { kind: 'standWall', wallId: w.id, standId: w.standId };
      panel.name = w.id;
      root.stands.add(panel);

      // Lantern sitting on the middle of the wall top, alternating red/white.
      var g = new THREE.Group();
      g.position.set((w.x1 + w.x2) / 2, H, (w.z1 + w.z2) / 2);
      g.userData = { kind: 'lantern', standId: w.standId };
      var cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 0.02;
      var body = new THREE.Mesh(lanternGeo, lanternMats[lanternIndex++ % 2]);
      body.scale.set(1, 1.25, 1);
      body.position.y = 0.04 + LANTERN_R * 1.25;
      var top = new THREE.Mesh(capGeo, capMat);
      top.position.y = 0.06 + LANTERN_R * 2.5;
      g.add(cap, body, top);
      root.stands.add(g);
    });

    // ---- rods -----------------------------------------------------------
    var up = new THREE.Vector3(0, 1, 0);
    EC.linkRods(layout.walls).forEach(function (r) {
      var dir = new THREE.Vector3(r.x2 - r.x1, 0, r.z2 - r.z1);
      var len = dir.length();
      if (len < 1e-6) return; // touching stands: nothing to bridge
      var rod = new THREE.Mesh(new THREE.CylinderGeometry(ROD_R, ROD_R, len, 8), rodMat);
      rod.quaternion.setFromUnitVectors(up, dir.normalize());
      rod.position.set((r.x1 + r.x2) / 2, H + ROD_R, (r.z1 + r.z2) / 2); // resting on the wall tops
      rod.userData = { kind: 'rod', fromStandId: r.fromStandId, toStandId: r.toStandId };
      root.rods.add(rod);
    });

    // ---- electrical boards ---------------------------------------------
    var boardMats = {
      main: new THREE.MeshLambertMaterial({ color: COLORS.mainBoard }),
      stand: new THREE.MeshLambertMaterial({ color: COLORS.standBoard })
    };
    (layout.boards || []).forEach(function (b) {
      var box = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), boardMats[b.kind === 'main' ? 'main' : 'stand']);
      box.position.set(b.x, b.h / 2, b.z);
      box.rotation.y = b.rot; // radians about +Y; w along X at rot 0
      box.userData = { kind: 'board', boardId: b.id, boardKind: b.kind, standId: b.standId };
      box.name = b.id;
      root.boards.add(box);
    });

    if (typeof EC.api.render === 'function') EC.api.render();
  }

  var API = { createState: createState, rebuild: rebuild, COLORS: COLORS };

  if (typeof module !== 'undefined') module.exports = API; else window.EC = Object.assign(window.EC || {}, API);
})();
