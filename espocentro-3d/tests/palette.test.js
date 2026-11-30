'use strict';

// Grayscale structure, colour only on the electrical boards (change request
// 2026-11-30, part A). The colours live as hex constants next to the code
// that uses them; these tests pin that every structural colour is a neutral
// grey (R = G = B) and that the boards keep saturated, distinct colours.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { PALETTE } = require(path.join(__dirname, '../js/scene.js'));
const { COLORS } = require(path.join(__dirname, '../js/stands.js'));
const { OVERLAY_COLORS } = require(path.join(__dirname, '../js/editor.js'));
const { HIGHLIGHT_COLORS } = require(path.join(__dirname, '../js/boards.js'));

const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const isGrey = (hex) => {
  const [r, g, b] = rgb(hex);
  return r === g && g === b;
};
const hexStr = (hex) => '0x' + hex.toString(16).padStart(6, '0');
const dist = (a, b) => {
  const p = rgb(a);
  const q = rgb(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

function assertAllGrey(obj, where) {
  for (const [k, v] of Object.entries(obj)) {
    const list = Array.isArray(v) ? v : [v];
    for (const hex of list) {
      assert.equal(typeof hex, 'number', where + '.' + k + ' is a hex number');
      assert.ok(isGrey(hex), where + '.' + k + ' = ' + hexStr(hex) + ' is not a neutral grey');
    }
  }
}

test('scene.js PALETTE names every structural colour of the hall', () => {
  assert.ok(PALETTE && typeof PALETTE === 'object', 'PALETTE exported');
  for (const k of [
    'background', 'outsideGround', 'mortar', 'brickShades', 'brickSpeckle', 'concrete', 'concreteNoise',
    'concreteJoint', 'exitSignBg', 'exitSignText', 'exitFrame', 'exitFrameEmissive', 'ceiling', 'beam',
    'lightStrip', 'barBody', 'barLabelBg', 'barLabelText', 'wcDoorLeaf', 'wcDoorFrame', 'wcDoorHandle',
    'wcDoorText', 'lightSky', 'lightGround', 'lightFill'
  ]) assert.ok(k in PALETTE, 'PALETTE.' + k + ' missing');
});

test('every hall colour (scene, canvases, lights) is a neutral grey', () => {
  assertAllGrey(PALETTE, 'PALETTE');
});

test('the brick texture still reads as brick: several shades, mortar clearly apart', () => {
  const shades = PALETTE.brickShades;
  assert.ok(new Set(shades).size >= 5, 'at least 5 distinct brick shades');
  const lv = (hex) => rgb(hex)[0];
  const spread = Math.max(...shades.map(lv)) - Math.min(...shades.map(lv));
  assert.ok(spread >= 30, 'brick shades span at least 30 levels, got ' + spread);
  for (const s of shades) assert.ok(Math.abs(lv(PALETTE.mortar) - lv(s)) >= 20, 'mortar too close to brick shade ' + hexStr(s));
});

test('the exit sign keeps a readable contrast between text and background', () => {
  assert.ok(Math.abs(rgb(PALETTE.exitSignBg)[0] - rgb(PALETTE.exitSignText)[0]) >= 120);
  assert.ok(rgb(PALETTE.exitSignBg)[0] >= 200, 'exit markings are light grey / white');
  assert.ok(rgb(PALETTE.exitFrame)[0] >= 200, 'exit frame is light grey / white');
});

test('the WC door lettering contrasts with the door leaf', () => {
  assert.ok(Math.abs(rgb(PALETTE.wcDoorLeaf)[0] - rgb(PALETTE.wcDoorText)[0]) >= 100);
});

test('stands.js: panels, rods and lanterns are grey, the lanterns alternate dark / light', () => {
  const { mainBoard, standBoard, ...structural } = COLORS;
  for (const k of ['standWall', 'rod', 'lanternDark', 'lanternDarkEmissive', 'lanternLight', 'lanternLightEmissive', 'lanternCap']) {
    assert.ok(k in structural, 'COLORS.' + k + ' missing');
  }
  assertAllGrey(structural, 'COLORS');
  assert.ok(rgb(COLORS.standWall)[0] >= 220, 'stand panels are white / light grey');
  assert.ok(rgb(COLORS.lanternLight)[0] - rgb(COLORS.lanternDark)[0] >= 80, 'lanterns alternate light and dark');
});

test('main boards are a saturated blue', () => {
  const [r, g, b] = rgb(COLORS.mainBoard);
  assert.ok(b >= 150 && b - Math.max(r, g) >= 100, 'main board ' + hexStr(COLORS.mainBoard) + ' is not blue-dominant');
});

test('stand boards are a saturated orange', () => {
  const [r, g, b] = rgb(COLORS.standBoard);
  assert.ok(r >= 200 && r > g && g > b && r - b >= 150, 'stand board ' + hexStr(COLORS.standBoard) + ' is not orange');
});

test('wall editor overlays (highlight, handles) are neutral and tell the two handle types apart', () => {
  for (const k of ['highlight', 'stem', 'endpoint', 'endpointRing', 'rotate', 'rotateRing']) assert.ok(k in OVERLAY_COLORS, 'OVERLAY_COLORS.' + k + ' missing');
  assertAllGrey(OVERLAY_COLORS, 'OVERLAY_COLORS');
  assert.ok(dist(OVERLAY_COLORS.endpoint, OVERLAY_COLORS.rotate) >= 150, 'endpoint and rotate handles look different');
});

test('the selected board highlight stays a colour, distinct from both board colours', () => {
  for (const k of ['selected', 'locked']) {
    assert.ok(!isGrey(HIGHLIGHT_COLORS[k]), 'HIGHLIGHT_COLORS.' + k + ' should be a colour');
    assert.ok(dist(HIGHLIGHT_COLORS[k], COLORS.mainBoard) >= 120, k + ' too close to the main board blue');
  }
  // Only main boards can be locked, so only "selected" ever sits on an orange board.
  assert.ok(dist(HIGHLIGHT_COLORS.selected, COLORS.standBoard) >= 120, 'selected too close to the stand board orange');
});
