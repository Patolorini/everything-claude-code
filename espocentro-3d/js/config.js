/*
 * Espocentro Padiglione A - static configuration and initial layout.
 *
 * Conventions (consumed by every later module):
 * - Units are metres. Long axis X runs 0..hall.length (70), short axis Z runs
 *   0..hall.width (19.5). Y is up. Plan-left long side is z = 0, plan-top is x = 0.
 * - exit.x / exit.z is the CENTRE of the opening on the hall wall; the opening
 *   spans x +/- width/2. exit.side is 'left' for the z = 0 wall and 'right'
 *   for the z = 19.5 wall. exit.label is the Italian name shown in the
 *   warnings, by position in the plan (x = 4 is the plan-top one).
 * - bar.x / bar.z is a centre point; w (along X) and d (along Z) are its
 *   footprint, read by scene.js (block) and walk.js (collision).
 * - wc = {id, x}: each WC is a closed door of CONFIG.wcDoor (w wide along X,
 *   h high) centred on wc.x in the z = hall.width (19.5) wall (scene.js
 *   wcDoorRect), so it has no z of its own; the main boards stand next to
 *   it. It is not an exit, keeps the wall solid and is not an obstacle.
 * - Wall = {id, standId, x1, z1, x2, z2, j1?, j2?}: a segment of height
 *   CONFIG.wallHeight. j1 / j2 (optional, non-empty strings) are the joint
 *   ids ("punto d'incontro") of endpoint 1 / 2: all wall endpoints that share
 *   a joint id are one meeting point and always coincide (2+ endpoints).
 *   The initial layout links the four corners of every stand ('j-s1-1'..).
 * - Board = {id, standId|null, kind:'main'|'stand', x, z, rot, w, d, h}:
 *   (x, z) is the footprint centre, rot is in radians about +Y, and at rot 0
 *   the width w lies along X and the depth d along Z. Main boards have
 *   standId null and reuse CONFIG.boardSize.
 * - Cable = {id, fromBoardId, fromPort, toBoardId, toPort}: one cable of the
 *   power network (power.js) from output fromPort of board fromBoardId to
 *   input toPort of board toBoardId (ports are 0-based logical indexes).
 *   CONFIG.ports gives the number of outputs / inputs per board kind: main
 *   boards (power sources) have outputs only, stand boards one input.
 * - Layout = {version:1, walls:[Wall], boards:[Board], cables?:[Cable]}: cables
 *   is optional (absent in the initial layout and in older files). Stand ids
 *   are 's1'..'s9'.
 *
 * Classic script with a UMD tail: module.exports in Node, merged into
 * window.EC in the browser. Wrapped in an IIFE so EC never becomes a global.
 */
(function () {
  'use strict';

  var BOARD_SIZE = { w: 0.6, d: 0.3, h: 1.2 };

  // PROVVISORIO: stime dalla pianta e da portali eventi, da verificare sul posto
  var CONFIG = {
    hall: { length: 70, width: 19.5, height: 6.5 },
    wallHeight: 2.5,
    snap: 0.1,
    minGap: 1.2,
    exits: [
      { id: 'exit-left-1', label: 'uscita sinistra in alto', x: 4, z: 0, width: 3, side: 'left' },
      { id: 'exit-left-2', label: 'uscita sinistra in basso', x: 66, z: 0, width: 3, side: 'left' },
      { id: 'exit-bar', label: 'uscita destra vicino al bar', x: 57, z: 19.5, width: 3, side: 'right' }
    ],
    wcs: [
      { id: 'wc-1', x: 2 }, // door in the z = hall.width wall
      { id: 'wc-2', x: 68 }
    ],
    wcDoor: { w: 0.9, h: 2.1 }, // closed WC door in the z = 19.5 wall
    bar: { x: 60, z: 18.5, w: 3, d: 1 }, // beside (not in front of) exit-bar at x = 57
    mainBoards: [
      { id: 'main-1', standId: null, kind: 'main', x: 4, z: 19.2, rot: 0, w: BOARD_SIZE.w, d: BOARD_SIZE.d, h: BOARD_SIZE.h },
      { id: 'main-2', standId: null, kind: 'main', x: 66, z: 19.2, rot: 0, w: BOARD_SIZE.w, d: BOARD_SIZE.d, h: BOARD_SIZE.h }
    ],
    boardSize: BOARD_SIZE,
    // Power network: logical ports per board kind (power.js).
    ports: { main: { outputs: 4, inputs: 0 }, stand: { outputs: 3, inputs: 1 } }
  };

  // Initial stand grid: 9 stands in a single line along X, centred on z = 9.75.
  // Pitch 6.8 (the brief's "about 6.85", kept on the 0.1 snap grid) leaves
  // 2.9 m aisles between stands and 5.8 m clear at each end.
  var STAND_COUNT = 9;
  var STAND_W = 3.9; // along X
  var STAND_D = 6.1; // along Z
  var PITCH = 6.8;
  var FIRST_X = 5.8;
  var CENTRE_Z = 9.75;

  // Snap to the 0.1 m grid without float drift (e.g. 5.8 + 6.8 * 3).
  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function initialLayout() {
    var walls = [];
    var z0 = round1(CENTRE_Z - STAND_D / 2);
    var z1 = round1(CENTRE_Z + STAND_D / 2);
    for (var i = 0; i < STAND_COUNT; i++) {
      var standId = 's' + (i + 1);
      var x0 = round1(FIRST_X + i * PITCH);
      var x1 = round1(x0 + STAND_W);
      var corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      for (var k = 0; k < 4; k++) {
        var a = corners[k];
        var b = corners[(k + 1) % 4];
        // Corner n (1..4) is corners[n - 1]: the joint 'j-<stand>-<n>' links
        // the end of the previous wall with the start of the next one.
        walls.push({
          id: standId + '-w' + (k + 1), standId: standId, x1: a[0], z1: a[1], x2: b[0], z2: b[1],
          j1: 'j-' + standId + '-' + (k + 1), j2: 'j-' + standId + '-' + ((k + 1) % 4 + 1)
        });
      }
    }
    var boards = CONFIG.mainBoards.map(function (b) {
      return Object.assign({}, b);
    });
    return { version: 1, walls: walls, boards: boards };
  }

  var EC = { CONFIG: CONFIG, initialLayout: initialLayout };

  if (typeof module !== 'undefined') module.exports = EC; else window.EC = Object.assign(window.EC || {}, EC);
})();
