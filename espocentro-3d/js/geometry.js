/*
 * Espocentro Padiglione A - pure 2D plan geometry helpers (X/Z plane, metres).
 *
 * Consumes EC.CONFIG (see config.js for the Wall / Board / exit conventions).
 * Every function is pure: inputs are never mutated.
 *
 * - Warning = {kind:'gap'|'exit', x, z, value}:
 *   'gap'  two walls of DIFFERENT stands closer than minGap (segment-to-segment);
 *          (x, z) is the midpoint of the two closest points, value the distance
 *          rounded to 2 decimals. Reported once per wall pair. Two walls
 *          that share a joint (wall.j1 / j2, a meeting point) are connected,
 *          not a narrow passage: never reported.
 *   'exit' a wall segment comes closer than minGap to an exit opening
 *          (exit.x +/- width/2 at z = exit.z), crossing it or standing in
 *          front of it; (x, z) is the exit centre, value the opening width.
 * - boardDistances(board, walls, hall) -> {wall, hallEdge, nearestWallId}:
 *   gaps measured from the board FOOTPRINT (w x d turned by rot), not its
 *   centre: wall = smallest footprint-to-wall-segment distance (0 when a wall
 *   touches, crosses or lies inside the footprint; Infinity with no walls),
 *   hallEdge = smallest corner-to-hall-edge distance (0 when touching).
 * - Rod = {fromStandId, toStandId, x1, z1, x2, z2}: links consecutive stands
 *   (stands = walls grouped by standId, ordered by the min X of their wall
 *   endpoints) through their nearest pair of wall endpoints.
 *
 * Classic script with a UMD tail: module.exports in Node, merged into
 * window.EC in the browser. Load after config.js.
 */
(function () {
  'use strict';

  // Resolved at call time so browser script order cannot leave it undefined.
  function config() {
    return typeof module !== 'undefined' ? require('./config.js').CONFIG : window.EC.CONFIG;
  }
  var EPS = 1e-9;

  function snap(v, step, enabled) {
    if (!enabled || !(step > 0)) return v;
    // toFixed(10) strips float drift such as 1.2000000000000002; +0 normalises -0.
    return parseFloat((Math.round(v / step) * step).toFixed(10)) + 0;
  }

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }

  function clampToHall(p, hall, margin) {
    var m = margin || 0;
    return { x: clamp(p.x, m, hall.length - m), z: clamp(p.z, m, hall.width - m) };
  }

  function wallLength(w) {
    return Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
  }

  function isDegenerate(w, eps) {
    return wallLength(w) < (eps === undefined ? 0.05 : eps);
  }

  // Closest point to p on segment ab.
  function closestOnSegment(p, a, b) {
    var dx = b.x - a.x;
    var dz = b.z - a.z;
    var len2 = dx * dx + dz * dz;
    var t = len2 < EPS ? 0 : clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / len2, 0, 1);
    return { x: a.x + t * dx, z: a.z + t * dz };
  }

  function distPointToSegment(p, a, b) {
    var c = closestOnSegment(p, a, b);
    return Math.hypot(p.x - c.x, p.z - c.z);
  }

  function cross(o, a, b) {
    return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  }

  // Intersection point of segments ab and cd (touching counts), or null.
  // For collinear overlaps, returns a point inside the overlap.
  function segmentIntersection(a, b, c, d) {
    var d1 = cross(c, d, a);
    var d2 = cross(c, d, b);
    var d3 = cross(a, b, c);
    var d4 = cross(a, b, d);
    if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
        ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) {
      var t = d1 / (d1 - d2);
      return { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
    }
    // Touching / collinear cases: an endpoint lies on the other segment.
    var candidates = [[a, c, d], [b, c, d], [c, a, b], [d, a, b]];
    for (var i = 0; i < candidates.length; i++) {
      var q = candidates[i];
      if (distPointToSegment(q[0], q[1], q[2]) < 1e-7) return { x: q[0].x, z: q[0].z };
    }
    return null;
  }

  // Closest points between segments ab and cd: {dist, p, q}.
  function segmentClosest(a, b, c, d) {
    var hit = segmentIntersection(a, b, c, d);
    if (hit) return { dist: 0, p: hit, q: hit };
    var best = null;
    var tries = [[a, c, d, false], [b, c, d, false], [c, a, b, true], [d, a, b, true]];
    for (var i = 0; i < tries.length; i++) {
      var t = tries[i];
      var on = closestOnSegment(t[0], t[1], t[2]);
      var dist = Math.hypot(t[0].x - on.x, t[0].z - on.z);
      if (!best || dist < best.dist) {
        best = t[3] ? { dist: dist, p: on, q: t[0] } : { dist: dist, p: t[0], q: on };
      }
    }
    return best;
  }

  function ends(w) {
    return [{ x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 }];
  }

  // Corners of the board footprint (w along X, d along Z at rot 0; turned by
  // rot about +Y like the mesh). Missing w / d count as 0 (a point).
  function footprint(board) {
    var hw = (board.w || 0) / 2;
    var hd = (board.d || 0) / 2;
    var c = Math.cos(board.rot || 0);
    var s = Math.sin(board.rot || 0);
    return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(function (l) {
      return { x: board.x + l[0] * c + l[1] * s, z: board.z - l[0] * s + l[1] * c };
    });
  }

  // True when p lies inside (or on) the footprint of board.
  function inFootprint(p, board) {
    var dx = p.x - board.x;
    var dz = p.z - board.z;
    var c = Math.cos(board.rot || 0);
    var s = Math.sin(board.rot || 0);
    return Math.abs(dx * c - dz * s) <= (board.w || 0) / 2 + EPS &&
      Math.abs(dx * s + dz * c) <= (board.d || 0) / 2 + EPS;
  }

  function boardDistances(board, walls, hall) {
    var corners = footprint(board);
    var best = Infinity;
    var bestId = null;
    (walls || []).forEach(function (w) {
      var e = ends(w);
      var dist = inFootprint(e[0], board) || inFootprint(e[1], board) ? 0 : Infinity;
      for (var k = 0; k < 4 && dist > 0; k++) {
        dist = Math.min(dist, segmentClosest(corners[k], corners[(k + 1) % 4], e[0], e[1]).dist);
      }
      if (dist < best) {
        best = dist;
        bestId = w.id;
      }
    });
    var hallEdge = Infinity;
    corners.forEach(function (p) {
      hallEdge = Math.min(hallEdge, p.x, hall.length - p.x, p.z, hall.width - p.z);
    });
    return { wall: best, hallEdge: Math.max(0, hallEdge), nearestWallId: bestId };
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  // True when the two walls have an endpoint in the same joint (j1 / j2).
  function shareJoint(a, b) {
    var ja = [a.j1, a.j2];
    return [b.j1, b.j2].some(function (j) {
      return typeof j === 'string' && j !== '' && ja.indexOf(j) !== -1;
    });
  }

  function clearanceWarnings(walls, exits, minGap) {
    var gap = minGap === undefined ? config().minGap : minGap;
    var out = [];
    walls = walls || [];
    (exits || []).forEach(function (ex) {
      var oa = { x: ex.x - ex.width / 2, z: ex.z };
      var ob = { x: ex.x + ex.width / 2, z: ex.z };
      // Blocked when a wall comes closer than minGap to the opening segment
      // (crossing it, lying on it, or standing just in front of it).
      var blocked = walls.some(function (w) {
        var e = ends(w);
        return segmentClosest(e[0], e[1], oa, ob).dist < gap - EPS;
      });
      if (blocked) out.push({ kind: 'exit', x: ex.x, z: ex.z, value: ex.width });
    });
    for (var i = 0; i < walls.length; i++) {
      for (var j = i + 1; j < walls.length; j++) {
        if (walls[i].standId === walls[j].standId || shareJoint(walls[i], walls[j])) continue;
        var a = ends(walls[i]);
        var b = ends(walls[j]);
        var c = segmentClosest(a[0], a[1], b[0], b[1]);
        if (c.dist < gap - EPS) {
          out.push({ kind: 'gap', x: (c.p.x + c.q.x) / 2, z: (c.p.z + c.q.z) / 2, value: round2(c.dist) });
        }
      }
    }
    return out;
  }

  function linkRods(walls) {
    var stands = {};
    var order = [];
    (walls || []).forEach(function (w) {
      var s = stands[w.standId];
      if (!s) {
        s = stands[w.standId] = { id: w.standId, minX: Infinity, points: [] };
        order.push(s);
      }
      s.minX = Math.min(s.minX, w.x1, w.x2);
      s.points.push({ x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 });
    });
    order.sort(function (a, b) {
      return a.minX - b.minX || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    var rods = [];
    for (var i = 1; i < order.length; i++) {
      var from = order[i - 1];
      var to = order[i];
      var best = null;
      from.points.forEach(function (p) {
        to.points.forEach(function (q) {
          var dist = Math.hypot(q.x - p.x, q.z - p.z);
          if (!best || dist < best.dist - EPS) best = { dist: dist, p: p, q: q };
        });
      });
      rods.push({ fromStandId: from.id, toStandId: to.id, x1: best.p.x, z1: best.p.z, x2: best.q.x, z2: best.q.z });
    }
    return rods;
  }

  var API = {
    snap: snap,
    clampToHall: clampToHall,
    wallLength: wallLength,
    isDegenerate: isDegenerate,
    distPointToSegment: distPointToSegment,
    boardDistances: boardDistances,
    clearanceWarnings: clearanceWarnings,
    linkRods: linkRods
  };

  if (typeof module !== 'undefined') module.exports = API; else window.EC = Object.assign(window.EC || {}, API);
})();
