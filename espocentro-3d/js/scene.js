/*
 * Espocentro Padiglione A - static Three.js scene of the empty hall.
 *
 * EC.createScene(canvas) -> {scene, camera, renderer, root, render}
 * - root = {hall, stands, rods, boards}: THREE.Group containers. hall holds the
 *   fixed building (floor, brick walls with exit openings, ceiling, beams,
 *   light strips, exit signs, WC and bar blocks); the other three start empty
 *   and are filled by later tasks.
 * - Tags in userData.kind for queries/tests: 'wall' (every brick wall mesh,
 *   lintels included), 'exitSign' (one group per exit), 'wc' (one group per
 *   WC, positioned at its CONFIG centre on the floor), 'bar' (one group at
 *   CONFIG.bar).
 * - Hall walls sit OUTSIDE the 70 x 19.5 interior (inner faces on x=0, x=70,
 *   z=0, z=19.5). Each exit is a real opening exit.width wide, DOOR_H tall,
 *   with a brick lintel above it.
 * - Initial camera: eye height 1.7 m near the x=0 end, looking along +X.
 *
 * Needs window.THREE (vendor/three.min.js, r149) at call time. Classic script
 * with a UMD tail; load after config.js.
 */
(function () {
  'use strict';

  var WALL_T = 0.3; // wall thickness, outside the interior
  var DOOR_H = 2.7; // exit opening height
  var EYE_H = 1.7;
  var BEAM_PITCH = 5; // exposed beams across Z every 5 m along X

  function config() {
    return typeof module !== 'undefined' ? require('./config.js').CONFIG : window.EC.CONFIG;
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // Deterministic PRNG so the textures look the same on every load.
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // Running-bond brick texture, one tile = 8 courses x 4 bricks.
  // Mapped to BRICK_TILE metres (1.2 wide x 0.6 high: 0.3 x 0.075 m bricks).
  var BRICK_TILE = { w: 1.2, h: 0.6 };
  function brickCanvas() {
    var W = 512;
    var H = 256;
    var c = makeCanvas(W, H);
    var g = c.getContext('2d');
    var rand = rng(7);
    g.fillStyle = '#cbbba3'; // mortar
    g.fillRect(0, 0, W, H);
    var rows = 8;
    var cols = 4;
    var bw = W / cols;
    var bh = H / rows;
    var m = 4; // mortar joint in px
    var palette = [
      [196, 150, 104], [184, 136, 92], [207, 168, 122], [170, 118, 80],
      [214, 182, 140], [160, 108, 74], [190, 158, 118]
    ];
    for (var r = 0; r < rows; r++) {
      var off = (r % 2) * (bw / 2);
      for (var k = -1; k <= cols; k++) {
        var p = palette[Math.floor(rand() * palette.length)];
        var j = (rand() - 0.5) * 18;
        g.fillStyle = 'rgb(' + Math.round(p[0] + j) + ',' + Math.round(p[1] + j) + ',' + Math.round(p[2] + j) + ')';
        g.fillRect(k * bw + off + m / 2, r * bh + m / 2, bw - m, bh - m);
      }
    }
    // Speckle for a fired-clay look.
    for (var i = 0; i < 6000; i++) {
      g.fillStyle = 'rgba(60,35,20,' + (rand() * 0.12).toFixed(3) + ')';
      g.fillRect(rand() * W, rand() * H, 2, 2);
    }
    return c;
  }

  // Grey concrete: noise plus slab joints; one tile = 5 x 5 m slab.
  function concreteCanvas() {
    var S = 256;
    var c = makeCanvas(S, S);
    var g = c.getContext('2d');
    var rand = rng(11);
    g.fillStyle = '#9a9a96';
    g.fillRect(0, 0, S, S);
    for (var i = 0; i < 9000; i++) {
      var v = Math.round(130 + rand() * 50);
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v - 3) + ',0.35)';
      g.fillRect(rand() * S, rand() * S, 2, 2);
    }
    g.strokeStyle = 'rgba(70,70,68,0.6)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, S, S);
    return c;
  }

  function labelCanvas(text, bg, fg, w, h) {
    var c = makeCanvas(w || 256, h || 128);
    var g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = fg;
    g.font = 'bold ' + Math.round(c.height * 0.5) + 'px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2);
    return c;
  }

  function createScene(canvas) {
    var THREE = window.THREE;
    var C = config();
    var L = C.hall.length;
    var Wd = C.hall.width;
    var H = C.hall.height;

    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdfe8ee); // daylight seen through the exits

    var camera = new THREE.PerspectiveCamera(65, 1, 0.05, 250);
    camera.position.set(1, EYE_H, Wd / 2);
    camera.lookAt(L, EYE_H, Wd / 2);

    var root = {
      hall: new THREE.Group(),
      stands: new THREE.Group(),
      rods: new THREE.Group(),
      boards: new THREE.Group()
    };
    root.hall.name = 'hall';
    root.stands.name = 'stands';
    root.rods.name = 'rods';
    root.boards.name = 'boards';
    scene.add(root.hall, root.stands, root.rods, root.boards);

    // ---- textures -------------------------------------------------------
    var brickBase = new THREE.CanvasTexture(brickCanvas());
    brickBase.encoding = THREE.sRGBEncoding;
    brickBase.wrapS = brickBase.wrapT = THREE.RepeatWrapping;
    brickBase.anisotropy = renderer.capabilities.getMaxAnisotropy();

    function brickMaterial(widthM, heightM) {
      var t = brickBase.clone();
      t.repeat.set(widthM / BRICK_TILE.w, heightM / BRICK_TILE.h);
      t.needsUpdate = true;
      return new THREE.MeshLambertMaterial({ map: t });
    }

    // ---- floor ----------------------------------------------------------
    var floorTex = new THREE.CanvasTexture(concreteCanvas());
    floorTex.encoding = THREE.sRGBEncoding;
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(L / 5, Wd / 5);
    floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(L, Wd), new THREE.MeshLambertMaterial({ map: floorTex }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(L / 2, 0, Wd / 2);
    floor.userData.kind = 'floor';
    root.hall.add(floor);

    // Outside ground beyond the exits, so openings read as doors to outdoors.
    var outside = new THREE.Mesh(
      new THREE.PlaneGeometry(L + 40, Wd + 40),
      new THREE.MeshLambertMaterial({ color: 0x8f9a86 })
    );
    outside.rotation.x = -Math.PI / 2;
    outside.position.set(L / 2, -0.01, Wd / 2);
    root.hall.add(outside);

    // ---- walls ----------------------------------------------------------
    // Box from (x0..x1) along X at a long side, or (z0..z1) along Z at an end.
    function wallBoxX(x0, x1, y0, y1, zCentre) {
      var w = x1 - x0;
      var h = y1 - y0;
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, WALL_T), brickMaterial(w, h));
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, zCentre);
      m.userData.kind = 'wall';
      root.hall.add(m);
      return m;
    }
    function wallBoxZ(z0, z1, y0, y1, xCentre) {
      var d = z1 - z0;
      var h = y1 - y0;
      var m = new THREE.Mesh(new THREE.BoxGeometry(WALL_T, h, d), brickMaterial(d, h));
      m.position.set(xCentre, (y0 + y1) / 2, (z0 + z1) / 2);
      m.userData.kind = 'wall';
      root.hall.add(m);
      return m;
    }

    // Long walls run past the corners by WALL_T so the end walls butt into them.
    function longWall(side) {
      var zc = side === 'left' ? -WALL_T / 2 : Wd + WALL_T / 2;
      var gaps = C.exits
        .filter(function (e) { return e.side === side; })
        .map(function (e) { return [e.x - e.width / 2, e.x + e.width / 2]; })
        .sort(function (a, b) { return a[0] - b[0]; });
      var cursor = -WALL_T;
      gaps.forEach(function (gap) {
        if (gap[0] > cursor) wallBoxX(cursor, gap[0], 0, H, zc);
        wallBoxX(gap[0], gap[1], DOOR_H, H, zc); // lintel
        cursor = gap[1];
      });
      if (L + WALL_T > cursor) wallBoxX(cursor, L + WALL_T, 0, H, zc);
    }
    longWall('left');
    longWall('right');
    wallBoxZ(0, Wd, 0, H, -WALL_T / 2);
    wallBoxZ(0, Wd, 0, H, L + WALL_T / 2);

    // ---- exits: green frame + illuminated sign over each opening ---------
    var signTex = new THREE.CanvasTexture(labelCanvas('USCITA  EXIT', '#13a538', '#ffffff', 512, 128));
    signTex.encoding = THREE.sRGBEncoding;
    var signMat = new THREE.MeshBasicMaterial({ map: signTex });
    var frameMat = new THREE.MeshLambertMaterial({ color: 0x1f8f3a, emissive: 0x0b3d18 });
    C.exits.forEach(function (e) {
      var inward = e.side === 'left' ? 1 : -1;
      var faceZ = e.side === 'left' ? 0 : Wd;
      var g = new THREE.Group();
      g.position.set(e.x, 0, faceZ + inward * 0.03);
      if (e.side === 'right') g.rotation.y = Math.PI; // sign faces into the hall
      g.userData.kind = 'exitSign';
      g.userData.exitId = e.id;
      g.name = e.id;
      var sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), signMat);
      sign.position.set(0, DOOR_H + 0.35, 0.02);
      g.add(sign);
      // Thin green door frame around the opening (posts + head), flush with the wall face.
      var post = new THREE.BoxGeometry(0.08, DOOR_H, 0.06);
      var p1 = new THREE.Mesh(post, frameMat);
      p1.position.set(-e.width / 2 - 0.04, DOOR_H / 2, 0);
      var p2 = new THREE.Mesh(post, frameMat);
      p2.position.set(e.width / 2 + 0.04, DOOR_H / 2, 0);
      var head = new THREE.Mesh(new THREE.BoxGeometry(e.width + 0.16, 0.08, 0.06), frameMat);
      head.position.set(0, DOOR_H + 0.04, 0);
      g.add(p1, p2, head);
      root.hall.add(g);
    });

    // ---- ceiling, exposed beams, light strips ----------------------------
    var ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(L, Wd),
      new THREE.MeshLambertMaterial({ color: 0x8c8a86, side: THREE.DoubleSide })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(L / 2, H, Wd / 2);
    ceiling.userData.kind = 'ceiling';
    root.hall.add(ceiling);

    var beamMat = new THREE.MeshLambertMaterial({ color: 0x5d5a55 });
    var beamGeo = new THREE.BoxGeometry(0.35, 0.6, Wd);
    for (var bx = BEAM_PITCH; bx < L; bx += BEAM_PITCH) {
      var beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(bx, H - 0.3, Wd / 2);
      beam.userData.kind = 'beam';
      root.hall.add(beam);
    }
    // Two longitudinal girders under the beams.
    [Wd / 3, (2 * Wd) / 3].forEach(function (z) {
      var girder = new THREE.Mesh(new THREE.BoxGeometry(L, 0.4, 0.3), beamMat);
      girder.position.set(L / 2, H - 0.8, z);
      girder.userData.kind = 'beam';
      root.hall.add(girder);
    });

    var stripMat = new THREE.MeshBasicMaterial({ color: 0xfffbea });
    var stripGeo = new THREE.BoxGeometry(BEAM_PITCH - 1.2, 0.06, 0.25);
    [Wd / 6, Wd / 2, (5 * Wd) / 6].forEach(function (z) {
      for (var sx = BEAM_PITCH / 2; sx < L; sx += BEAM_PITCH) {
        var strip = new THREE.Mesh(stripGeo, stripMat);
        strip.position.set(sx, H - 0.65, z);
        strip.userData.kind = 'lightStrip';
        root.hall.add(strip);
      }
    });

    // ---- WC and bar blocks ----------------------------------------------
    function labelledBlock(kind, text, x, z, w, d, h, color, labelBg) {
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      g.userData.kind = kind;
      var box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: color }));
      box.position.y = h / 2;
      g.add(box);
      var tex = new THREE.CanvasTexture(labelCanvas(text, labelBg, '#ffffff'));
      tex.encoding = THREE.sRGBEncoding;
      var label = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.8, 1.6), 0.6), new THREE.MeshBasicMaterial({ map: tex }));
      // Label on the face pointing into the hall (blocks sit on the z=19.5 side
      // in CONFIG; face -Z if the block is in the far half, +Z otherwise).
      var facesMinusZ = z > Wd / 2;
      label.position.set(0, Math.min(h - 0.4, 2), facesMinusZ ? -d / 2 - 0.01 : d / 2 + 0.01);
      if (facesMinusZ) label.rotation.y = Math.PI;
      g.add(label);
      root.hall.add(g);
      return g;
    }
    C.wcs.forEach(function (wc) {
      var g = labelledBlock('wc', 'WC', wc.x, wc.z, wc.w, wc.d, 2.5, 0xd9dde2, '#2b5f9e');
      g.userData.wcId = wc.id;
      g.name = wc.id;
    });
    labelledBlock('bar', 'BAR', C.bar.x, C.bar.z, C.bar.w, C.bar.d, 1.1, 0x7a4a2a, '#a0522d').name = 'bar';

    // ---- lights ---------------------------------------------------------
    scene.add(new THREE.HemisphereLight(0xfff8ec, 0x6b6660, 0.75));
    scene.add(new THREE.AmbientLight(0xffffff, 0.2));
    var sun = new THREE.DirectionalLight(0xffffff, 0.35);
    sun.position.set(20, 30, 5);
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0xfff2dd, 0.2);
    fill.position.set(60, 20, 25);
    scene.add(fill);

    // ---- sizing / render ------------------------------------------------
    function resize() {
      var w = canvas.clientWidth || window.innerWidth;
      var h = canvas.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    function render() {
      renderer.render(scene, camera);
    }
    resize();
    window.addEventListener('resize', function () {
      resize();
      render();
    });

    return { scene: scene, camera: camera, renderer: renderer, root: root, render: render };
  }

  var API = { createScene: createScene };

  if (typeof module !== 'undefined') module.exports = API; else window.EC = Object.assign(window.EC || {}, API);
})();
