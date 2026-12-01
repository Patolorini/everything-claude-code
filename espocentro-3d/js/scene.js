/*
 * Espocentro Padiglione A - static Three.js scene of the empty hall.
 *
 * EC.createScene(canvas) -> {scene, camera, renderer, root, render}
 * - root = {hall, stands, rods, boards, cables}: THREE.Group containers. hall
 *   holds the fixed building (floor, brick walls with exit openings, ceiling,
 *   beams, light strips, exit signs, WC doors and the bar block); the others
 *   start empty and are filled by stands.js rebuild (cables: the power
 *   network, see power.js).
 * - Tags in userData.kind for queries/tests: 'wall' (every brick wall mesh,
 *   lintels included), 'exitSign' (one group per exit), 'wcDoor' (the door
 *   leaf mesh of each WC, userData.wcId), 'bar' (one group at CONFIG.bar).
 * - Every structural colour is a neutral grey (R = G = B) from PALETTE, the
 *   canvas textures included; only the electrical boards, their LEDs and the
 *   cables (stands.js) and the warning markers (warnings.js) are coloured.
 * - WC doors: wcDoorRect(wc, cfg) -> {x, x0, x1, y0, y1, w, h, z, side} is the
 *   closed door of a WC on the inner face of the z = hall.width wall, centred
 *   on wc.x, CONFIG.wcDoor sized (pure, Node and browser). The door is drawn
 *   in front of the solid wall (frame, leaf lettered 'WC', handle): it is not
 *   an exit, does not open the wall and is not an obstacle (the walker stops
 *   at the wall anyway).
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

  // Structural colours (hex). Every entry must stay a neutral grey: see
  // tests/palette.test.js and the smoke grey checks.
  var PALETTE = {
    background: 0xe4e4e4, // daylight seen through the exits
    outsideGround: 0x8c8c8c, // ground beyond the exits (frames the top view)
    mortar: 0xd2d2d2, // lighter than every brick, so the courses still read
    brickShades: [0x8c8c8c, 0x808080, 0x9a9a9a, 0x747474, 0xa6a6a6, 0x6c6c6c, 0x949494],
    brickSpeckle: 0x282828,
    concrete: 0x9a9a9a,
    concreteNoise: 0x828282, // darkest noise level; up to +50
    concreteJoint: 0x464646,
    exitSignBg: 0xf2f2f2,
    exitSignText: 0x2e2e2e,
    exitFrame: 0xe0e0e0,
    exitFrameEmissive: 0x3c3c3c,
    ceiling: 0x8a8a8a,
    beam: 0x5a5a5a,
    lightStrip: 0xf8f8f8,
    barBody: 0x6a6a6a,
    barLabelBg: 0x4a4a4a,
    barLabelText: 0xffffff,
    wcDoorLeaf: 0x7a7a7a,
    wcDoorFrame: 0xd4d4d4,
    wcDoorHandle: 0x2a2a2a,
    wcDoorText: 0xf5f5f5,
    lightSky: 0xffffff,
    lightGround: 0x666666,
    lightFill: 0xffffff
  };

  function css(hex) {
    return '#' + hex.toString(16).padStart(6, '0');
  }
  function rgba(hex, a) {
    return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')';
  }

  function config() {
    return typeof module !== 'undefined' ? require('./config.js').CONFIG : window.EC.CONFIG;
  }

  // The closed door of a WC on the inner face of the z = hall.width wall.
  function wcDoorRect(wc, cfg) {
    var C = cfg || config();
    var w = C.wcDoor.w;
    var h = C.wcDoor.h;
    return { x: wc.x, x0: wc.x - w / 2, x1: wc.x + w / 2, y0: 0, y1: h, w: w, h: h, z: C.hall.width, side: 'right' };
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
    g.fillStyle = css(PALETTE.mortar);
    g.fillRect(0, 0, W, H);
    var rows = 8;
    var cols = 4;
    var bw = W / cols;
    var bh = H / rows;
    var m = 4; // mortar joint in px
    var palette = PALETTE.brickShades.map(function (hex) {
      return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    });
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
      g.fillStyle = rgba(PALETTE.brickSpeckle, (rand() * 0.12).toFixed(3));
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
    g.fillStyle = css(PALETTE.concrete);
    g.fillRect(0, 0, S, S);
    var base = PALETTE.concreteNoise;
    for (var i = 0; i < 9000; i++) {
      var v = Math.round(rand() * 50);
      g.fillStyle = 'rgba(' + (((base >> 16) & 255) + v) + ',' + (((base >> 8) & 255) + v) + ',' + ((base & 255) + v) + ',0.35)';
      g.fillRect(rand() * S, rand() * S, 2, 2);
    }
    g.strokeStyle = rgba(PALETTE.concreteJoint, 0.6);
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

  // Door leaf face: grey leaf, a recessed panel outline and 'WC' at eye level.
  // Aspect matches CONFIG.wcDoor (0.9 x 2.1 m).
  function wcDoorCanvas() {
    var W = 192;
    var H = 448;
    var c = makeCanvas(W, H);
    var g = c.getContext('2d');
    g.fillStyle = css(PALETTE.wcDoorLeaf);
    g.fillRect(0, 0, W, H);
    g.strokeStyle = css(PALETTE.wcDoorHandle);
    g.globalAlpha = 0.35;
    g.lineWidth = 3;
    g.strokeRect(20, 20, W - 40, H * 0.42);
    g.strokeRect(20, H * 0.42 + 40, W - 40, H * 0.58 - 60);
    g.globalAlpha = 1;
    g.fillStyle = css(PALETTE.wcDoorText);
    g.font = 'bold 76px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('WC', W / 2, H * 0.24);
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
    scene.background = new THREE.Color(PALETTE.background); // daylight seen through the exits

    var camera = new THREE.PerspectiveCamera(65, 1, 0.05, 250);
    camera.position.set(1, EYE_H, Wd / 2);
    camera.lookAt(L, EYE_H, Wd / 2);

    var root = {
      hall: new THREE.Group(),
      stands: new THREE.Group(),
      rods: new THREE.Group(),
      boards: new THREE.Group(),
      cables: new THREE.Group()
    };
    root.hall.name = 'hall';
    root.stands.name = 'stands';
    root.rods.name = 'rods';
    root.boards.name = 'boards';
    root.cables.name = 'cables';
    scene.add(root.hall, root.stands, root.rods, root.boards, root.cables);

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
      new THREE.MeshLambertMaterial({ color: PALETTE.outsideGround })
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

    // ---- exits: light frame + illuminated sign over each opening ---------
    var signTex = new THREE.CanvasTexture(labelCanvas('USCITA  EXIT', css(PALETTE.exitSignBg), css(PALETTE.exitSignText), 512, 128));
    signTex.encoding = THREE.sRGBEncoding;
    var signMat = new THREE.MeshBasicMaterial({ map: signTex });
    var frameMat = new THREE.MeshLambertMaterial({ color: PALETTE.exitFrame, emissive: PALETTE.exitFrameEmissive });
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
      // Thin light door frame around the opening (posts + head), flush with the wall face.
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
      new THREE.MeshLambertMaterial({ color: PALETTE.ceiling, side: THREE.DoubleSide })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(L / 2, H, Wd / 2);
    ceiling.userData.kind = 'ceiling';
    root.hall.add(ceiling);

    var beamMat = new THREE.MeshLambertMaterial({ color: PALETTE.beam });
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

    var stripMat = new THREE.MeshBasicMaterial({ color: PALETTE.lightStrip });
    var stripGeo = new THREE.BoxGeometry(BEAM_PITCH - 1.2, 0.06, 0.25);
    [Wd / 6, Wd / 2, (5 * Wd) / 6].forEach(function (z) {
      for (var sx = BEAM_PITCH / 2; sx < L; sx += BEAM_PITCH) {
        var strip = new THREE.Mesh(stripGeo, stripMat);
        strip.position.set(sx, H - 0.65, z);
        strip.userData.kind = 'lightStrip';
        root.hall.add(strip);
      }
    });

    // ---- bar block --------------------------------------------------------
    function labelledBlock(kind, text, x, z, w, d, h, color, labelBg, labelFg) {
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      g.userData.kind = kind;
      var box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: color }));
      box.position.y = h / 2;
      g.add(box);
      var tex = new THREE.CanvasTexture(labelCanvas(text, labelBg, labelFg));
      tex.encoding = THREE.sRGBEncoding;
      var label = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.8, 1.6), 0.6), new THREE.MeshBasicMaterial({ map: tex }));
      // Label on the face pointing into the hall (the bar sits on the z=19.5
      // side in CONFIG; face -Z if the block is in the far half, +Z otherwise).
      var facesMinusZ = z > Wd / 2;
      label.position.set(0, Math.min(h - 0.4, 2), facesMinusZ ? -d / 2 - 0.01 : d / 2 + 0.01);
      if (facesMinusZ) label.rotation.y = Math.PI;
      g.add(label);
      root.hall.add(g);
      return g;
    }
    labelledBlock('bar', 'BAR', C.bar.x, C.bar.z, C.bar.w, C.bar.d, 1.1, PALETTE.barBody, css(PALETTE.barLabelBg), css(PALETTE.barLabelText)).name = 'bar';

    // ---- WC doors: closed doors in the z = 19.5 wall, not exits ----------
    // Built in front of the solid wall (the wall keeps no gap): frame, leaf
    // lettered 'WC' on its hall side, handle. The group is turned by pi so
    // its local +Z (the lettered face) points into the hall (-Z).
    var DOOR_T = 0.04; // leaf thickness
    var FRAME_W = 0.08;
    var FRAME_T = 0.07;
    var doorTex = new THREE.CanvasTexture(wcDoorCanvas());
    doorTex.encoding = THREE.sRGBEncoding;
    doorTex.userData = { text: 'WC' };
    var leafSide = new THREE.MeshLambertMaterial({ color: PALETTE.wcDoorLeaf });
    var leafFront = new THREE.MeshLambertMaterial({ map: doorTex });
    // BoxGeometry groups: +x, -x, +y, -y, +z (lettered), -z.
    var leafMats = [leafSide, leafSide, leafSide, leafSide, leafFront, leafSide];
    var doorFrameMat = new THREE.MeshLambertMaterial({ color: PALETTE.wcDoorFrame });
    var handleMat = new THREE.MeshLambertMaterial({ color: PALETTE.wcDoorHandle });
    C.wcs.forEach(function (wc) {
      var d = wcDoorRect(wc, C);
      var g = new THREE.Group();
      g.position.set(d.x, 0, d.z);
      g.rotation.y = Math.PI;
      g.name = wc.id;
      g.userData.wcId = wc.id;
      var leaf = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, DOOR_T), leafMats);
      leaf.position.set(0, d.h / 2, 0.005 + DOOR_T / 2); // just off the wall face
      leaf.userData = { kind: 'wcDoor', wcId: wc.id };
      leaf.name = wc.id + '-door';
      var postGeo = new THREE.BoxGeometry(FRAME_W, d.h + FRAME_W, FRAME_T);
      var p1 = new THREE.Mesh(postGeo, doorFrameMat);
      p1.position.set(-d.w / 2 - FRAME_W / 2, (d.h + FRAME_W) / 2, FRAME_T / 2);
      var p2 = new THREE.Mesh(postGeo, doorFrameMat);
      p2.position.set(d.w / 2 + FRAME_W / 2, (d.h + FRAME_W) / 2, FRAME_T / 2);
      var head = new THREE.Mesh(new THREE.BoxGeometry(d.w + 2 * FRAME_W, FRAME_W, FRAME_T), doorFrameMat);
      head.position.set(0, d.h + FRAME_W / 2, FRAME_T / 2);
      var plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.012), handleMat);
      plate.position.set(d.w / 2 - 0.1, 1.0, 0.005 + DOOR_T + 0.006);
      var lever = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.03), handleMat);
      lever.position.set(d.w / 2 - 0.15, 1.03, 0.005 + DOOR_T + 0.03);
      g.add(leaf, p1, p2, head, plate, lever);
      root.hall.add(g);
    });

    // ---- lights ---------------------------------------------------------
    scene.add(new THREE.HemisphereLight(PALETTE.lightSky, PALETTE.lightGround, 0.75));
    scene.add(new THREE.AmbientLight(0xffffff, 0.2));
    var sun = new THREE.DirectionalLight(0xffffff, 0.35);
    sun.position.set(20, 30, 5);
    scene.add(sun);
    var fill = new THREE.DirectionalLight(PALETTE.lightFill, 0.2);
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

  var API = { createScene: createScene, wcDoorRect: wcDoorRect, PALETTE: PALETTE };

  if (typeof module !== 'undefined') module.exports = API; else window.EC = Object.assign(window.EC || {}, API);
})();
