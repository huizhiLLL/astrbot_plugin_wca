// Generated from pinned CubeRoot sources; see third_party/cuberoot/NOTICE.md. Do not edit.

// photo_runtime/entry.mjs
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");

// third_party/cuberoot/core/packages/shared/src/cube-photo/pixels.ts
function resizePhotoPixels(image, maxDimension = 640) {
  if (!Number.isInteger(maxDimension) || maxDimension < 32 || maxDimension > 720 || !Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1 || image.width > 4096 || image.height > 4096 || image.data.length !== image.width * image.height * 4) throw new Error("invalid-pixels");
  const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale));
  if (width === image.width && height === image.height) return image;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = x * image.width / width, x1 = (x + 1) * image.width / width;
    const y0 = y * image.height / height, y1 = (y + 1) * image.height / height;
    const total = (x1 - x0) * (y1 - y0), sums = [0, 0, 0];
    for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy++) for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx++) {
      const weight = (Math.min(sx + 1, x1) - Math.max(sx, x0)) * (Math.min(sy + 1, y1) - Math.max(sy, y0));
      const offset2 = (sy * image.width + sx) * 4, alpha = image.data[offset2 + 3] / 255;
      for (let c = 0; c < 3; c++) sums[c] += (image.data[offset2 + c] * alpha + 255 * (1 - alpha)) * weight;
    }
    const offset = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) data[offset + c] = Math.round(sums[c] / total);
    data[offset + 3] = 255;
  }
  return { width, height, data };
}

// third_party/cuberoot/core/packages/shared/src/cube-photo/geometry.ts
var FACE_INDICES = {
  top: [0, 3, 2, 1],
  left: [1, 2, 5, 4],
  right: [2, 3, 6, 5]
};
var distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
var lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function faceQuad(corners, face) {
  return FACE_INDICES[face].map((i) => corners[i]);
}
function homography(q) {
  const [a, b, c, d] = q;
  const dx = a.x - b.x + c.x - d.x, dy = a.y - b.y + c.y - d.y;
  const bx = b.x - c.x, by = b.y - c.y, dx2 = d.x - c.x, dy2 = d.y - c.y;
  const det = bx * dy2 - dx2 * by;
  if (Math.abs(det) < 1e-6) return null;
  const g = (dx * dy2 - dx2 * dy) / det, h = (bx * dy - dx * by) / det;
  return [
    b.x - a.x + g * b.x,
    d.x - a.x + h * d.x,
    a.x,
    b.y - a.y + g * b.y,
    d.y - a.y + h * d.y,
    a.y,
    g,
    h
  ];
}
function project(h, u, v) {
  const denominator = h[6] * u + h[7] * v + 1;
  return { x: (h[0] * u + h[1] * v + h[2]) / denominator, y: (h[3] * u + h[4] * v + h[5]) / denominator };
}
function validQuad(q, minArea = 4) {
  if (q.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
  const cross = q.map((a, i) => {
    const b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  });
  if (!cross.every((v) => v > 0) && !cross.every((v) => v < 0)) return false;
  const area = Math.abs(q.reduce((n, p, i) => n + p.x * q[(i + 1) % 4].y - p.y * q[(i + 1) % 4].x, 0)) / 2;
  const h = homography(q);
  return area >= minArea && !!h && [1, 1 + h[6], 1 + h[7], 1 + h[6] + h[7]].every((v) => v > 0.05);
}

// third_party/cuberoot/core/packages/shared/src/cube-photo/detect.ts
var PI = Math.PI;
var clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
var angleDistance = (a, b) => Math.min(Math.abs(a - b), PI - Math.abs(a - b));
function edgesOf(image) {
  const { width: w, height: h, data } = image;
  const size = w * h, raw = new Float32Array(size), gx = new Float32Array(size), gy = new Float32Array(size);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    let best = 0;
    for (let c = 0; c < 3; c++) {
      const at = (dx2, dy2) => data[((y + dy2) * w + x + dx2) * 4 + c];
      const dx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
      const dy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
      const magnitude = Math.hypot(dx, dy) / 1020;
      if (magnitude > best) {
        best = magnitude;
        gx[i] = dx;
        gy[i] = dy;
      }
    }
    raw[i] = best;
  }
  const strength = new Float32Array(size);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    let m = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const value = raw[(y + dy) * w + x + dx];
      m = Math.max(m, value / (value + 0.16) * (1 - 0.07 * (dx * dx + dy * dy)));
    }
    strength[y * w + x] = m;
  }
  return { width: w, height: h, strength, gx, gy };
}
function houghLines(edges) {
  const { width: w, height: h, gx, gy } = edges;
  const radius = Math.ceil(Math.hypot(w, h)), bins = radius * 2 + 1, angles = 180;
  const votes = new Float32Array(bins * angles);
  const cos = Array.from({ length: angles }, (_, i) => Math.cos(i * PI / angles));
  const sin = Array.from({ length: angles }, (_, i) => Math.sin(i * PI / angles));
  for (let y = 3; y < h - 3; y += 2) for (let x = 3; x < w - 3; x += 2) {
    const i = y * w + x, magnitude = Math.hypot(gx[i], gy[i]) / 1020;
    if (magnitude < 0.09) continue;
    let normal = Math.atan2(gy[i], gx[i]);
    if (normal < 0) normal += PI;
    const angle = Math.round(normal * angles / PI);
    for (let offset = -4; offset <= 4; offset++) {
      const a = (angle + offset + angles) % angles;
      const rho = Math.round(x * cos[a] + y * sin[a]) + radius;
      votes[a * bins + rho] += Math.min(magnitude, 0.5);
    }
  }
  const peaks = [];
  for (let a = 0; a < angles; a++) for (let r = 1; r < bins - 1; r++) {
    const value = votes[a * bins + r];
    if (value < 3 || value < votes[a * bins + r - 1] || value < votes[a * bins + r + 1]) continue;
    peaks.push({ angle: a * PI / angles, rho: r - radius, votes: value });
  }
  peaks.sort((a, b) => b.votes - a.votes);
  const selected = [];
  for (const line of peaks) {
    if (selected.some((other) => {
      const wrap = Math.abs(other.angle - line.angle) > PI / 2;
      return angleDistance(other.angle, line.angle) < 5 * PI / 180 && Math.abs(other.rho - (wrap ? -line.rho : line.rho)) < 7;
    })) continue;
    selected.push(line);
    if (selected.length === 100) break;
  }
  return selected;
}
function intersect(a, b) {
  const ax = Math.cos(a.angle), ay = Math.sin(a.angle), bx = Math.cos(b.angle), by = Math.sin(b.angle);
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 0.15) return null;
  return { x: (a.rho * by - ay * b.rho) / det, y: (ax * b.rho - a.rho * bx) / det };
}
function lineSupport(e, a, b) {
  if (!Number.isFinite(a.x + a.y + b.x + b.y)) return 0;
  const count = clamp(Math.ceil(distance(a, b) / 5), 10, 40);
  let sum = 0;
  for (let j = 1; j < count; j++) {
    const p = lerp(a, b, j / count), x = Math.round(p.x), y = Math.round(p.y);
    if (x >= 2 && x < e.width - 2 && y >= 2 && y < e.height - 2) sum += e.strength[y * e.width + x];
  }
  return sum / (count - 1);
}
function cellCoherence(image, q, rows = 3) {
  const h = homography(q);
  if (!h) return 0;
  let total = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < 3; x++) {
    const colors = [];
    for (const [du, dv] of [[0.5, 0.5], [0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]]) {
      const p = project(h, (x + du) / 3, (y + dv) / 3), px = Math.round(p.x), py = Math.round(p.y);
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) return 0;
      const i = (py * image.width + px) * 4;
      colors.push([image.data[i], image.data[i + 1], image.data[i + 2]]);
    }
    const variance = colors.slice(1).reduce((sum, rgb) => sum + Math.hypot(...rgb.map((c, i) => c - colors[0][i])) / 441.7, 0) / 4;
    total += Math.max(0, 1 - variance * 3);
  }
  return total / (rows * 3);
}
function topScore(image, e, q) {
  if (!asTop(q) || !validQuad(q, image.width * image.height * 8e-3)) return 0;
  if (q.some((p) => p.x < 2 || p.y < 2 || p.x > e.width - 3 || p.y > e.height - 3)) return 0;
  const lengths = q.map((p, i) => distance(p, q[(i + 1) % 4]));
  if (Math.min(...lengths) < 30 || Math.max(...lengths) / Math.min(...lengths) > 3.2) return 0;
  const h = homography(q);
  let support = 0, internal = 0;
  for (let j = 0; j <= 3; j++) {
    const s = (lineSupport(e, project(h, 0, j / 3), project(h, 1, j / 3)) + lineSupport(e, project(h, j / 3, 0), project(h, j / 3, 1))) / 2;
    support += s;
    if (j === 1 || j === 2) internal += s;
  }
  const i1 = lineSupport(e, project(h, 1 / 3, 0), project(h, 1 / 3, 1));
  const i2 = lineSupport(e, project(h, 0, 1 / 3), project(h, 1, 1 / 3));
  return (support / 4 * 0.5 + internal / 2 * 0.3 + Math.min(i1, i2) * 0.2) * (0.55 + 0.45 * cellCoherence(image, q));
}
function lineFamilies(lines) {
  const seeds = [];
  const ordered = [...lines].sort((a, b) => {
    const strength = (l) => lines.reduce((s, x) => s + (angleDistance(x.angle, l.angle) < 10 * PI / 180 ? x.votes : 0), 0);
    return strength(b) - strength(a);
  });
  for (const l of ordered) {
    if (seeds.every((a) => angleDistance(a, l.angle) > 20 * PI / 180)) seeds.push(l.angle);
    if (seeds.length === 6) break;
  }
  return seeds.map((a) => lines.filter((l) => angleDistance(l.angle, a) < 20 * PI / 180).slice(0, 22));
}
function boundaryPairs(lines, w, h) {
  const center = { x: w / 2, y: h / 2 };
  const offset = (l, ref) => {
    const sign = Math.cos(l.angle - ref.angle) < 0 ? -1 : 1;
    return sign * (l.rho - center.x * Math.cos(l.angle) - center.y * Math.sin(l.angle));
  };
  const pairs = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j], ao = offset(a, a), bo = offset(b, a), gap = Math.abs(ao - bo);
    if (gap < Math.min(w, h) * 0.09 || gap > Math.max(w, h) * 0.8) continue;
    pairs.push([a, b]);
  }
  return pairs;
}
function asTop(points) {
  const center = { x: points.reduce((s, p) => s + p.x, 0) / 4, y: points.reduce((s, p) => s + p.y, 0) / 4 };
  const sorted = [...points].sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
  const first = sorted.reduce((best, p, i) => p.y < sorted[best].y ? i : best, 0);
  const q = sorted.map((_, i) => sorted[(i + first) % 4]);
  const spanX = Math.max(...q.map((p) => p.x)) - Math.min(...q.map((p) => p.x));
  const spanY = Math.max(...q.map((p) => p.y)) - Math.min(...q.map((p) => p.y));
  if (q[2].y < Math.max(q[1].y, q[3].y) - spanY * 0.1 || spanY / spanX > 1.1 || spanY / spanX < 0.16) return null;
  const left = Math.min(q[1].x, q[3].x), right = Math.max(q[1].x, q[3].x);
  if ([q[0], q[2]].some((p) => p.x < left + spanX * 0.08 || p.x > right - spanX * 0.08)) return null;
  return q;
}
function refineTop(image, edges, original) {
  let q = original.map((p) => ({ ...p })), score = topScore(image, edges, q);
  for (const step of [4, 2, 1]) for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 4; i++) for (const axis of ["x", "y"]) for (const sign of [-1, 1]) {
      const proposal = q.map((p) => ({ ...p }));
      proposal[i][axis] += sign * step;
      const next = topScore(image, edges, proposal);
      if (next > score) {
        q = proposal;
        score = next;
      }
    }
  }
  return { q, score };
}
function extrude(q, dx, dy, dw) {
  const h = homography(q);
  if (!h) return null;
  const lower = (u, v) => {
    const weight = 1 + h[6] * u + h[7] * v;
    const p = project(h, u, v), z = weight + dw;
    return z > 0.1 ? { x: (p.x * weight + dx) / z, y: (p.y * weight + dy) / z } : { x: NaN, y: NaN };
  };
  const corners = [q[0], q[3], q[2], q[1], lower(0, 1), lower(1, 1), lower(1, 0)];
  if (!validQuad(faceQuad(corners, "left")) || !validQuad(faceQuad(corners, "right"))) return null;
  if (corners[5].y <= corners[2].y) return null;
  return corners;
}
function sideScore(image, edges, corners) {
  const scores = ["left", "right"].map((face) => {
    const q = faceQuad(corners, face), h = homography(q);
    const row2 = lineSupport(edges, project(h, 0, 1 / 3), project(h, 1, 1 / 3));
    let columns = 0;
    for (let i = 0; i <= 3; i++) columns += lineSupport(edges, project(h, i / 3, 0.03), project(h, i / 3, 1 / 3));
    return (row2 * 0.6 + columns / 4 * 0.4) * (0.6 + cellCoherence(image, q, 1) * 0.4);
  });
  return (scores[0] + scores[1]) * 0.35 + Math.min(...scores) * 0.3;
}
function hasColorEvidence(image, corners) {
  let colored = 0;
  for (const face of ["top", "left", "right"]) {
    const h = homography(faceQuad(corners, face));
    for (let row2 = 0; row2 < (face === "top" ? 3 : 1); row2++) for (let col2 = 0; col2 < 3; col2++) {
      let support = 0;
      for (const [du, dv] of [[0.4, 0.4], [0.6, 0.4], [0.4, 0.6], [0.6, 0.6]]) {
        const p = project(h, (col2 + du) / 3, (row2 + dv) / 3), x = Math.round(p.x), y = Math.round(p.y);
        if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
        const i = (y * image.width + x) * 4;
        const hi = Math.max(image.data[i], image.data[i + 1], image.data[i + 2]);
        const lo = Math.min(image.data[i], image.data[i + 1], image.data[i + 2]);
        if (hi > 40 && hi - lo > 25 && (hi - lo) / hi > 0.25) support++;
      }
      if (support >= 3) colored++;
    }
  }
  return colored >= 3;
}
function fitSides(image, edges, q) {
  const size = (distance(q[2], q[1]) + distance(q[2], q[3])) / 2;
  let best = null;
  const h = homography(q), weight = 1 + h[6] + h[7];
  for (const angle of [60, 75, 90, 105, 120]) for (const factor of [0.65, 0.9, 1.15, 1.4, 1.7]) for (const dw of [-0.15, 0, 0.15]) {
    const dx = Math.cos(angle * PI / 180) * size * factor * weight + q[2].x * dw;
    const dy = Math.sin(angle * PI / 180) * size * factor * weight + q[2].y * dw;
    const corners = extrude(q, dx, dy, dw);
    if (!corners) continue;
    const score = sideScore(image, edges, corners);
    if (!best || score > best.score) best = { corners, score, params: [dx, dy, dw] };
  }
  if (!best) return null;
  for (const step of [size * 0.1, size * 0.04, 2]) for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 3; i++) for (const sign of [-1, 1]) {
    const params = [...best.params];
    if (i === 2) {
      const delta = sign * step / (size * 3);
      params[0] += q[2].x * delta;
      params[1] += q[2].y * delta;
      params[2] += delta;
    } else params[i] += sign * step;
    if (Math.abs(params[2]) > 0.45) continue;
    const corners = extrude(q, params[0], params[1], params[2]);
    if (!corners || distance(corners[2], corners[5]) < size * 0.5 || distance(corners[2], corners[5]) > size * 2) continue;
    const score = sideScore(image, edges, corners);
    if (score > best.score) best = { corners, score, params };
  }
  return best;
}
function detectCubePhoto(image) {
  if (image.width < 32 || image.height < 32 || image.width > 720 || image.height > 720 || image.data.length !== image.width * image.height * 4) throw new Error("invalid_image_dimensions");
  const edges = edgesOf(image), lines = houghLines(edges);
  if (lines.length < 8) return { candidates: [], lineCount: lines.length, reason: "no-edges" };
  const families = lineFamilies(lines), pairs = families.map((f) => boundaryPairs(f, image.width, image.height));
  const proposals = [];
  for (let i = 0; i < families.length; i++) for (let j = i + 1; j < families.length; j++) {
    if (angleDistance(families[i][0].angle, families[j][0].angle) < 25 * PI / 180) continue;
    for (const a of pairs[i]) for (const b of pairs[j]) {
      const points = [intersect(a[0], b[0]), intersect(a[0], b[1]), intersect(a[1], b[1]), intersect(a[1], b[0])];
      if (points.some((p) => !p)) continue;
      const q = asTop(points);
      if (!q) continue;
      const score = topScore(image, edges, q);
      if (score > 0.32) proposals.push({ q, score });
    }
  }
  proposals.sort((a, b) => b.score - a.score);
  const distinct = [];
  for (const p of proposals) {
    if (distinct.some((x) => x.q.reduce((s, q, i) => s + distance(q, p.q[i]), 0) / 4 < 12)) continue;
    distinct.push(p);
    if (distinct.length === 16) break;
  }
  const candidates = [];
  for (const p of distinct) {
    const top = refineTop(image, edges, p.q), sides = fitSides(image, edges, top.q);
    if (!sides || top.score < 0.34 || top.score < 0.42 && sides.score < 0.55 || sides.score < 0.32 || !hasColorEvidence(image, sides.corners)) continue;
    candidates.push({ corners: sides.corners, topSupport: top.score, sideSupport: sides.score });
  }
  candidates.sort((a, b) => b.topSupport * 0.6 + b.sideSupport * 0.4 - (a.topSupport * 0.6 + a.sideSupport * 0.4));
  return { candidates: candidates.slice(0, 4), lineCount: lines.length, reason: candidates.length ? "ok" : "no-grid" };
}

// third_party/cuberoot/core/packages/puzzle-solvers/src/kociemba/cube.ts
var CORNER_FACELET = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51]
];
var EDGE_FACELET = [
  [5, 10],
  [7, 19],
  [3, 37],
  [1, 46],
  [32, 16],
  [28, 25],
  [30, 43],
  [34, 52],
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14]
];
function solvedCubie() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  };
}
function cloneCubie(c) {
  return {
    cp: c.cp.slice(),
    co: c.co.slice(),
    ep: c.ep.slice(),
    eo: c.eo.slice()
  };
}
function multiply(a, b) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}
var MOVE_U = {
  cp: [3, 0, 1, 2, 4, 5, 6, 7],
  co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
var MOVE_R = {
  cp: [4, 1, 2, 0, 7, 5, 6, 3],
  co: [2, 0, 0, 1, 1, 0, 0, 2],
  ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
var MOVE_F = {
  cp: [1, 5, 2, 3, 0, 4, 6, 7],
  co: [1, 2, 0, 0, 2, 1, 0, 0],
  ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]
};
var MOVE_D = {
  cp: [0, 1, 2, 3, 5, 6, 7, 4],
  co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
var MOVE_L = {
  cp: [0, 2, 6, 3, 4, 1, 5, 7],
  co: [0, 1, 2, 0, 0, 2, 1, 0],
  ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
var MOVE_B = {
  cp: [0, 1, 3, 7, 4, 5, 2, 6],
  co: [0, 0, 1, 2, 0, 0, 2, 1],
  ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
  eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]
};
var BASIC_MOVES = [MOVE_U, MOVE_R, MOVE_F, MOVE_D, MOVE_L, MOVE_B];
var FACE_NAMES = ["U", "R", "F", "D", "L", "B"];
var ALL_MOVES = (() => {
  const out = [];
  for (let f = 0; f < 6; f++) {
    let cur = solvedCubie();
    for (let p = 0; p < 3; p++) {
      cur = multiply(cur, BASIC_MOVES[f]);
      out.push(cloneCubie(cur));
    }
  }
  return out;
})();
var MOVE_NAMES = (() => {
  const suffix = ["", "2", "'"];
  const out = [];
  for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) out.push(FACE_NAMES[f] + suffix[p]);
  return out;
})();
var INV_MOVE = (() => {
  const out = new Array(18);
  for (let f = 0; f < 6; f++) {
    out[f * 3 + 0] = f * 3 + 2;
    out[f * 3 + 1] = f * 3 + 1;
    out[f * 3 + 2] = f * 3 + 0;
  }
  return out;
})();

// third_party/cuberoot/core/packages/shared/src/alg_notation.ts
function duplicateAlgKey(alg) {
  return alg.replace(/([↑↓·])(?=\s|$)/g, "$1").replace(/([)）])(?=[0-9'])/g, "$1\0").replace(/[()（）\s]/g, "");
}
var ROTATIONS = "xyz";
var SLICES = "MSEmse";
var WIDE_LOWER = "rludfb";
function canonicalize3x3WideMoves(alg) {
  return alg.replace(/([RLUDFB])w/g, (_, face) => face.toLowerCase());
}
var MOVE_RE = /^(\d+(?:-\d+)?)?([RLUDFBMSExyzrludfbmse])(w?)(\d*)('?)/;
function kindOf(base, wide, layer) {
  if (ROTATIONS.includes(base)) return "rotation";
  if (SLICES.includes(base)) return "slice";
  if (wide || WIDE_LOWER.includes(base) || layer) return "wide";
  return "face";
}
function tokenizeMoves(alg) {
  const moves = [];
  const junk = [];
  let i = 0;
  while (i < alg.length) {
    if (/\s/.test(alg[i])) {
      i++;
      continue;
    }
    const m = MOVE_RE.exec(alg.slice(i));
    if (m) {
      const [raw, layer, base, w, digits, prime] = m;
      const amount = (digits ? Number(digits) : 1) * (prime ? -1 : 1);
      moves.push({
        raw,
        family: base + w,
        ...layer ? { layer } : {},
        amount,
        kind: kindOf(base, w === "w", layer)
      });
      i += raw.length;
      continue;
    }
    let j = i;
    while (j < alg.length && !/\s/.test(alg[j])) j++;
    junk.push(alg.slice(i, j));
    i = j;
  }
  return { moves, junk };
}
function stripGripMarks(s) {
  return s.replace(/[↑↓·]/g, " ");
}
function stripFtnBlocks(s) {
  let out = "";
  let cursor = 0;
  while (cursor < s.length) {
    const open = s.indexOf("[", cursor);
    if (open < 0) break;
    const close = s.indexOf("]", open + 1);
    if (close < 0) break;
    out += s.slice(cursor, open);
    cursor = close + 1;
  }
  return out + s.slice(cursor);
}
function stripPushMarks(s) {
  return s.replace(/(\S)p(?=\s|$)/g, "$1");
}
function stripComments(s) {
  return s.replace(/\/\/[^\n]*/g, "");
}
function stripUpstreamMarks(s) {
  return s.replace(/[=*]/g, "");
}
function cubeOnly(s) {
  return stripPushMarks(stripGripMarks(stripUpstreamMarks(stripFtnBlocks(stripComments(s))))).replace(/\s+/g, " ").trim();
}
function renderMove(m) {
  const n = Math.abs(m.amount);
  return `${m.layer ?? ""}${m.family}${n === 1 ? "" : n}${m.amount < 0 ? "'" : ""}`;
}
function invertMoveString(s) {
  const { moves, junk } = tokenizeMoves(s);
  if (junk.length) throw new Error(`\u8BA4\u4E0D\u51FA\u6765\u7684\u8BB0\u53F7:${junk.join(" ")}`);
  return moves.reverse().map((m) => renderMove({ ...m, amount: -m.amount })).join(" ");
}
function expandGroups(s) {
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "(") {
      toks.push({ t: "(" });
      i++;
      continue;
    }
    if (c === ")") {
      i++;
      let d = "";
      while (i < s.length && /\d/.test(s[i])) d += s[i++];
      let inv = false;
      if (s[i] === "'") {
        inv = true;
        i++;
      }
      toks.push({ t: ")", rep: d ? Number(d) : 1, inv });
      continue;
    }
    let j = i;
    while (j < s.length && !"()".includes(s[j])) j++;
    toks.push({ t: "m", s: s.slice(i, j) });
    i = j;
  }
  let k = 0;
  const walk = (depth) => {
    const out = [];
    while (k < toks.length) {
      const tk = toks[k];
      if (tk.t === "m") {
        out.push(tk.s);
        k++;
        continue;
      }
      if (tk.t === "(") {
        k++;
        out.push(...walk(depth + 1));
        continue;
      }
      k++;
      if (depth === 0) throw new Error('\u591A\u51FA\u4E00\u4E2A ")"');
      const body = Array.from({ length: tk.rep }, () => out).flat();
      return tk.inv ? [invertMoveString(body.join(" "))] : body;
    }
    if (depth !== 0) throw new Error('\u5C11\u4E00\u4E2A ")"');
    return out;
  };
  return walk(0).join(" ").replace(/\s+/g, " ").trim();
}
function moveCost(m, metric) {
  if (metric === "etm") return 1;
  if (m.kind === "rotation") return 0;
  const turns = Math.abs(m.amount);
  switch (metric) {
    case "stm":
      return 1;
    case "sqtm":
      return turns;
    case "htm":
      return m.kind === "slice" ? 2 : 1;
    case "qtm":
      return (m.kind === "slice" ? 2 : 1) * turns;
  }
}
function flattenAlg(alg) {
  const clean = cubeOnly(alg);
  try {
    return expandGroups(clean);
  } catch {
    return clean.replace(/[()]\d*'?/g, " ").replace(/\s+/g, " ").trim();
  }
}
function toMoveStringStrict(alg) {
  const { moves, junk } = tokenizeMoves(expandGroups(cubeOnly(alg)));
  if (junk.length) throw new Error(`\u8BA4\u4E0D\u51FA\u6765\u7684\u8BB0\u53F7:${junk.join(" ")}`);
  return moves.map((m) => m.raw).join(" ");
}
function countMoves(alg, metric) {
  if (!alg) return 0;
  return tokenizeMoves(flattenAlg(alg)).moves.reduce((n, m) => n + moveCost(m, metric), 0);
}
var stm = (alg) => countMoves(alg, "stm");
function mergeAdjacentMoves(s) {
  const { moves, junk } = tokenizeMoves(s);
  if (junk.length) throw new Error(`\u8BA4\u4E0D\u51FA\u6765\u7684\u8BB0\u53F7:${junk.join(" ")}`);
  const out = [];
  for (const m of moves) {
    const prev = out[out.length - 1];
    if (prev && prev.family === m.family && (prev.layer ?? "") === (m.layer ?? "")) {
      const amount = ((prev.amount + m.amount) % 4 + 4) % 4;
      out.pop();
      if (amount !== 0) out.push({ ...prev, amount: amount === 3 ? -1 : amount, raw: "" });
      continue;
    }
    out.push(m);
  }
  return out.map((m) => renderMove(m)).join(" ");
}

// third_party/cuberoot/core/packages/shared/src/smart_cube/cubie.ts
function cubieMultiply(a, b) {
  const ca = new Array(8);
  for (let c = 0; c < 8; c++) {
    const src = a.ca[b.ca[c] & 7];
    ca[c] = src & 7 | ((src >> 3) + (b.ca[c] >> 3)) % 3 << 3;
  }
  const ea = new Array(12);
  for (let e = 0; e < 12; e++) ea[e] = a.ea[b.ea[e] >> 1] ^ b.ea[e] & 1;
  return { ca, ea };
}
var MOVE_CUBIES = (() => {
  const base = {
    0: { ca: [3, 0, 1, 2, 4, 5, 6, 7], ea: [6, 0, 2, 4, 8, 10, 12, 14, 16, 18, 20, 22] },
    3: { ca: [20, 1, 2, 8, 15, 5, 6, 19], ea: [16, 2, 4, 6, 22, 10, 12, 14, 8, 18, 20, 0] },
    6: { ca: [9, 21, 2, 3, 16, 12, 6, 7], ea: [0, 19, 4, 6, 8, 17, 12, 14, 3, 11, 20, 22] },
    9: { ca: [0, 1, 2, 3, 5, 6, 7, 4], ea: [0, 2, 4, 6, 10, 12, 14, 8, 16, 18, 20, 22] },
    12: { ca: [0, 10, 22, 3, 4, 17, 13, 7], ea: [0, 2, 20, 6, 8, 10, 18, 14, 16, 4, 12, 22] },
    15: { ca: [0, 1, 11, 23, 4, 5, 18, 14], ea: [0, 2, 4, 23, 8, 10, 12, 21, 16, 18, 7, 15] }
  };
  const out = [];
  for (let axis = 0; axis < 18; axis += 3) {
    out[axis] = base[axis];
    out[axis + 1] = cubieMultiply(out[axis], base[axis]);
    out[axis + 2] = cubieMultiply(out[axis + 1], base[axis]);
  }
  return out;
})();

// third_party/cuberoot/core/packages/shared/src/cube_facelet.ts
var FACES = "URFDLB";
var STICKER_SIBLINGS = (() => {
  const out = Array.from({ length: 54 }, () => []);
  for (const [a, b, c] of CORNER_FACELET) {
    out[a] = [b, c];
    out[b] = [a, c];
    out[c] = [a, b];
  }
  for (const [a, b] of EDGE_FACELET) {
    out[a] = [b];
    out[b] = [a];
  }
  return out;
})();
function normalizeFacelet(s) {
  const cleaned = s.replace(/\s+/g, "").toUpperCase();
  if (cleaned.length !== 54) {
    throw new Error(`facelet length ${cleaned.length}, expected 54`);
  }
  return cleaned;
}
function faceletToCubie(facelet) {
  const s = normalizeFacelet(facelet);
  const centers = s[4] + s[13] + s[22] + s[31] + s[40] + s[49];
  const f = new Array(54);
  let count = 0;
  for (let i = 0; i < 54; i++) {
    const idx = centers.indexOf(s[i]);
    if (idx === -1) throw new Error(`facelet ${i} char '${s[i]}' not in centers '${centers}'`);
    f[i] = idx;
    count += 1 << idx * 4;
  }
  if (count !== 10066329) {
    throw new Error("facelet color counts != 9 each");
  }
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) {
      if (f[CORNER_FACELET[i][ori]] === 0 || f[CORNER_FACELET[i][ori]] === 3) break;
    }
    if (ori === 3) throw new Error(`corner ${i}: no U/D sticker found`);
    const col1 = f[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = f[CORNER_FACELET[i][(ori + 2) % 3]];
    let found = false;
    for (let j = 0; j < 8; j++) {
      if (col1 === Math.floor(CORNER_FACELET[j][1] / 9) && col2 === Math.floor(CORNER_FACELET[j][2] / 9)) {
        cp[i] = j;
        co[i] = ori;
        found = true;
        break;
      }
    }
    if (!found) throw new Error(`corner ${i}: no matching piece for colors (${col1},${col2})`);
  }
  for (let i = 0; i < 12; i++) {
    let found = false;
    for (let j = 0; j < 12; j++) {
      const a0 = Math.floor(EDGE_FACELET[j][0] / 9);
      const a1 = Math.floor(EDGE_FACELET[j][1] / 9);
      if (f[EDGE_FACELET[i][0]] === a0 && f[EDGE_FACELET[i][1]] === a1) {
        ep[i] = j;
        eo[i] = 0;
        found = true;
        break;
      }
      if (f[EDGE_FACELET[i][0]] === a1 && f[EDGE_FACELET[i][1]] === a0) {
        ep[i] = j;
        eo[i] = 1;
        found = true;
        break;
      }
    }
    if (!found) throw new Error(`edge ${i}: no matching piece`);
  }
  return { cp, co, ep, eo };
}
function cubieToFacelet(c) {
  const f = new Array(54);
  for (let i = 0; i < 54; i++) f[i] = FACES[Math.floor(i / 9)];
  for (let pos = 0; pos < 8; pos++) {
    const piece = c.cp[pos];
    const ori = c.co[pos];
    for (let n = 0; n < 3; n++) {
      const slotFacelet = CORNER_FACELET[pos][(n + ori) % 3];
      const colorFace = Math.floor(CORNER_FACELET[piece][n] / 9);
      f[slotFacelet] = FACES[colorFace];
    }
  }
  for (let pos = 0; pos < 12; pos++) {
    const piece = c.ep[pos];
    const ori = c.eo[pos];
    for (let n = 0; n < 2; n++) {
      const slotFacelet = EDGE_FACELET[pos][(n + ori) % 2];
      const colorFace = Math.floor(EDGE_FACELET[piece][n] / 9);
      f[slotFacelet] = FACES[colorFace];
    }
  }
  return f.join("");
}
function validateCubie(c) {
  const seenC = new Set(c.cp);
  if (seenC.size !== 8) return "corner permutation not bijective (some piece appears twice)";
  const seenE = new Set(c.ep);
  if (seenE.size !== 12) return "edge permutation not bijective (some piece appears twice)";
  let coSum = 0;
  for (const v of c.co) coSum += v;
  if (coSum % 3 !== 0) return `corner orientation sum ${coSum} not divisible by 3 (one corner is twisted)`;
  let eoSum = 0;
  for (const v of c.eo) eoSum += v;
  if (eoSum % 2 !== 0) return `edge orientation sum ${eoSum} not divisible by 2 (one edge is flipped)`;
  if (permParity(c.cp) !== permParity(c.ep)) {
    return "corner/edge permutation parity mismatch (single 2-cycle swap is impossible)";
  }
  return null;
}
function permParity(p) {
  let parity2 = 0;
  const visited = new Array(p.length).fill(false);
  for (let i = 0; i < p.length; i++) {
    if (visited[i]) continue;
    let j = i;
    let cycleLen = 0;
    while (!visited[j]) {
      visited[j] = true;
      j = p[j];
      cycleLen++;
    }
    if (cycleLen > 0) parity2 ^= cycleLen - 1 & 1;
  }
  return parity2;
}
function validateFacelet(s) {
  let cube;
  try {
    cube = faceletToCubie(s);
  } catch (e) {
    return e.message;
  }
  return validateCubie(cube);
}

// third_party/cuberoot/core/packages/puzzle-solvers/src/cube-moves.ts
var SLICE_TO_WIDE = {
  // M = inverse L slice → realized as Lw' L
  M: { face: "L", flip: false },
  E: { face: "D", flip: false },
  S: { face: "F", flip: false }
};
var ROTATION_TO_FACE = {
  x: "R",
  y: "U",
  z: "F"
};
function parseToken(raw) {
  const tok = raw.trim();
  if (!tok) return [];
  if (tok.startsWith("//") || tok.startsWith("#")) return [];
  if (/[+-]{2}/.test(tok)) return [];
  const re = /^(\d+)?([UDFBLRMESxyz])(w)?(\d+)?('?)$/;
  const m = re.exec(tok);
  if (!m) {
    const lower = /^([udfblr])(\d+)?('?)$/;
    const lm = lower.exec(tok);
    if (lm) {
      const face2 = lm[1].toUpperCase();
      const amount2 = parseAmount(lm[2], lm[3]);
      return [{ face: face2, amount: amount2, layers: 2, isRotation: false }];
    }
    return [];
  }
  const sliceDepth = m[1] ? parseInt(m[1], 10) : void 0;
  const letter = m[2];
  const wide = !!m[3];
  const amount = parseAmount(m[4], m[5]);
  if (letter === "x" || letter === "y" || letter === "z") {
    return [{
      face: ROTATION_TO_FACE[letter],
      amount,
      layers: 0,
      // 0 means "all layers" — caller substitutes N.
      isRotation: true
    }];
  }
  if (letter === "M" || letter === "E" || letter === "S") {
    const conv = SLICE_TO_WIDE[letter];
    return [
      { face: conv.face, amount, layers: 2, isRotation: false },
      { face: conv.face, amount: invertAmount(amount), layers: 1, isRotation: false }
    ];
  }
  const face = letter;
  let layers = 1;
  if (wide) layers = 2;
  if (sliceDepth !== void 0) layers = sliceDepth;
  return [{ face, amount, layers, isRotation: false }];
}
function parseAmount(digits, prime) {
  const n = digits ? parseInt(digits, 10) : 1;
  const sign = prime === "'" ? -1 : 1;
  if (n === 2) return sign === 1 ? 2 : -2;
  const reduced = (n * sign % 4 + 4) % 4;
  if (reduced === 0) return 2;
  if (reduced === 1) return 1;
  if (reduced === 2) return 2;
  return -1;
}
function invertAmount(a) {
  if (a === 1) return -1;
  if (a === -1) return 1;
  return a;
}
function parseScramble(scramble) {
  if (!scramble) return [];
  const tokens = scramble.split(/[\s,]+/).filter(Boolean);
  const out = [];
  for (const t of tokens) {
    out.push(...parseToken(t));
  }
  return out;
}

// third_party/cuberoot/core/packages/shared/src/timer/reconstruct/state.ts
function solved(n) {
  const fill = (c) => Array.from({ length: n * n }, () => c);
  return {
    U: fill("U"),
    D: fill("D"),
    F: fill("F"),
    B: fill("B"),
    L: fill("L"),
    R: fill("R")
  };
}
function cloneFaces(f) {
  return {
    U: f.U.slice(),
    D: f.D.slice(),
    F: f.F.slice(),
    B: f.B.slice(),
    L: f.L.slice(),
    R: f.R.slice()
  };
}
function rotateFace(face, n, dir) {
  const out = new Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = face[r * n + c];
      let nr, nc;
      if (dir === 1) {
        nr = c;
        nc = n - 1 - r;
      } else if (dir === -1) {
        nr = n - 1 - c;
        nc = r;
      } else {
        nr = n - 1 - r;
        nc = n - 1 - c;
      }
      out[nr * n + nc] = v;
    }
  }
  for (let i = 0; i < n * n; i++) face[i] = out[i];
}
function row(n, r) {
  const out = [];
  for (let c = 0; c < n; c++) out.push(r * n + c);
  return out;
}
function rowReversed(n, r) {
  return row(n, r).slice().reverse();
}
function col(n, c) {
  const out = [];
  for (let r = 0; r < n; r++) out.push(r * n + c);
  return out;
}
function colReversed(n, c) {
  return col(n, c).slice().reverse();
}
var TURN_TABLES = {
  U: {
    faces: ["F", "L", "B", "R"],
    strips: [
      (n, k) => row(n, k),
      (n, k) => row(n, k),
      (n, k) => row(n, k),
      (n, k) => row(n, k)
    ]
  },
  /* -------------- D turn --------------
   * D-cw viewed from BELOW. By similar derivation: D's adjacent strips are
   * the bottom rows of F, R, B, L. The cycle (CW from below) goes the
   * other way around the cube than U-cw:
   *   FDL → RDL? Let's just use the rule: D-cw cycles F→R, R→B, B→L, L→F.
   * (Because viewed from above, D rotation is CCW, opposite of U.)
   *
   * Bottom row index = n-1. Read L→R as col 0..n-1 of row n-1.
   * Sticker at F[bottom-row, col=0] = FDL, which under D-cw goes to RDL =
   * R[bottom-row, col=0]. So strips align directly: F-pos-0 → R-pos-0.
   * cycle = [F, R, B, L].
   */
  D: {
    faces: ["F", "R", "B", "L"],
    strips: [
      (n, k) => row(n, n - 1 - k),
      (n, k) => row(n, n - 1 - k),
      (n, k) => row(n, n - 1 - k),
      (n, k) => row(n, n - 1 - k)
    ]
  },
  /* -------------- R turn --------------
   * R-cw viewed from the right side. Adjacent strips: right column of F,
   * U, B, D.
   *
   * Reasoning: R-cw rotates the right slice. FUR cubie goes to UBR (top
   * back right). FUR's F-sticker (at F's top-right corner) moves to U at
   * top's back-right corner.
   *
   * cycle (sticker-flow, F→U→B→D→F):
   *   F-right-col → U-right-col → B-left-col → D-right-col → F-right-col
   *
   * Orientation note: B face's "right column" in our layout — recall B's
   * col 0 = side touching R (since L F R B and looking at B from the back,
   * its local-left touches L... wait, see below — convention has B's
   * col 0 toward L).
   *
   * Restating carefully. Net: |L|F|R|B|. So in the net B is to the right
   * of R; B's col 0 (its local-left) is the edge touching R. Therefore
   * the column of B touching R is col 0, NOT n-1.
   *
   * So R-turn touches: F col n-1, U col n-1, B col 0, D col n-1.
   *
   * Direction reversal: F's right column read top-to-bottom corresponds
   * to FUR→FDR. After R-cw, F's column moves to U's right column. U's
   * right column read in what direction? U row 0 = back, row n-1 = front.
   * U's right col = col n-1 = the column of U touching R. U[row 0, col
   * n-1] = back-up-right = BUR; U[row n-1, col n-1] = front-up-right = FUR.
   * So U-right-col read top-to-bottom = BUR→FUR (back to front).
   *
   * Under R-cw, F's stickers in the right column FROM top TO bottom
   * (FUR→FDR) go to U's right column FROM where to where? FUR's F
   * sticker goes to U at... R-cw moves cubies F→U→B→D. FUR (cubie) goes
   * to BUR. The F-sticker on FUR ends up where on BUR? BUR has stickers
   * on B, U, R. The original F-face direction has now rotated 90° to
   * point in the U direction. So FUR's F-sticker becomes BUR's U-sticker.
   * BUR's U position = U[row 0, col n-1].
   *
   * So F[row 0, col n-1] (top of F's right col) → U[row 0, col n-1] (back
   * of U's right col).
   *
   * If we read F's right col top-to-bottom = [FUR, ..., FDR] = positions
   * mapping to U-right-col-back-to-front = [BUR, ..., FUR]. So position
   * 0 of F-strip (top) maps to position 0 of U-strip (back).
   *
   * Define U's strip = U-right-col read TOP-TO-BOTTOM in U's array which
   * is back-to-front. F's strip = F-right-col read top-to-bottom. Both
   * have position-0 at the "back/up" end and position-(n-1) at the
   * "front/down" end. So they align directly: same direction of reading
   * gives same correspondence under R-cw.
   *
   * For B: BUR's U-sticker (which used to be F's right-col top sticker)
   * goes next to... R-cw moves U→B. UBR cubie goes to DBR. The U-sticker
   * on BUR rotates to a B-direction sticker on DBR. DBR's B position =
   * B[row n-1, col 0] (since B's row 0=top, col 0 touches R).
   *
   * Wait I need to track this strip-by-strip. The whole strip on F
   * (top→bottom) is [FUR,...,FDR]. After R-cw it's at U-right-col read
   * back→front = U[row 0..n-1, col n-1]. So at this point the strip on U
   * is positionally [BUR-spot, ..., FUR-spot] holding stickers
   * [F's-FUR-sticker, ..., F's-FDR-sticker].
   *
   * Next R-cw application: that strip moves from U to B. Specifically
   * from U-right-col (back→front) to B-left-col (?→?). Read direction on
   * B: BUR cubie's U-sticker → DBR cubie's B-sticker. BUR is at U[row 0,
   * col n-1] = position 0 of U-strip. DBR is at B[row n-1, col 0] =
   * position n-1 of B-strip if we read B's left col top→bottom, OR
   * position 0 if we read it bottom→top.
   *
   * To keep position 0 mapping to position 0, define B's strip as
   * B-LEFT-col read BOTTOM-TO-TOP, i.e. row (n-1)..0 at col 0.
   *
   * Continuing: from B back to D. DBR cubie's B-sticker → DFR cubie's
   * D-sticker. DBR is at B[row n-1, col 0] = position 0 of B-strip
   * (bottom-to-top), so it maps to position 0 of D-strip. DFR's D
   * position = D[row 0, col n-1] (D row 0 = front, col n-1 = right).
   *
   * To make D-strip's position 0 = D[row 0, col n-1], read D-right-col
   * TOP-TO-BOTTOM: D[row 0, col n-1], D[row 1, col n-1], ..., D[row n-1,
   * col n-1] = DFR, ..., DBR.
   *
   * Final: from D back to F. DBR cubie's D-sticker → FDR cubie's F-sticker.
   * D-strip position n-1 (DBR) → F-strip position n-1 (FDR). Good.
   *
   * Summary R-cw:
   *   cycle: [F, U, B, D]
   *   F-strip at depth k: column (n-1-k), top-to-bottom.
   *   U-strip at depth k: column (n-1-k), top-to-bottom (which is back-to-front).
   *   B-strip at depth k: column k, BOTTOM-to-top.
   *   D-strip at depth k: column (n-1-k), top-to-bottom (which is front-to-back).
   */
  R: {
    faces: ["F", "U", "B", "D"],
    strips: [
      (n, k) => col(n, n - 1 - k),
      // F top→bottom
      (n, k) => col(n, n - 1 - k),
      // U top→bottom (back→front)
      (n, k) => colReversed(n, k),
      // B bottom→top
      (n, k) => col(n, n - 1 - k)
      // D top→bottom (front→back)
    ]
  },
  /* -------------- L turn --------------
   * Mirror of R. By analogous derivation (just the mirror image):
   *   cycle: [F, D, B, U]
   *   F-strip at depth k: col k, top-to-bottom.
   *   D-strip at depth k: col k, bottom-to-top.
   *   B-strip at depth k: col (n-1-k), bottom-to-top.
   *   U-strip at depth k: col k, top-to-bottom.
   *
   * Verification at the FUL cubie: L-cw moves FUL → BUL. F's left-col-top
   * = F[0,0] = FUL's F-sticker. After L-cw goes to U at BUL = U[0,0].
   * F-strip pos 0 = F[0,0]; second face is D, then B, then U. So we'd
   * map F→D first: FUL's F-sticker should go to D? L-cw cycles F→D→B→U?
   *
   * Actually I realize I should double-check L's cycle direction. L is on
   * the left, viewed from the LEFT side. L-cw seen from the left:
   * compass viewed from the left: U=top, F=right (front is to the right
   * when looking at L from outside the cube), D=bottom, B=left. CW going
   * from north: U→F→D→B→U. So cubies cycle U→F→D→B. In sticker terms,
   * L-cw moves stickers F-left-col → U-left-col? No, sticker-flow follows
   * cubie-flow: a sticker on U at the L-strip moves to F at the L-strip.
   *
   * Wait I had R as [F, U, B, D] — sticker-flow F→U→B→D. By symmetry L is
   * [F, D, B, U] — sticker-flow F→D→B→U.
   *
   * Sanity at FUL: F-left-col-top = F[0,0]. Under L-cw (sticker-flow F→D),
   * F's left col goes to D's left col. The F-sticker at FUL goes to D at
   * what corner? L-cw on FUL: F→D direction means cubie FUL → DFL. The
   * F-direction face on FUL becomes D-direction face on DFL? L-cw
   * rotates around L axis: U-direction at L-side becomes F-direction at
   * L-side, F-direction becomes D, D becomes B, B becomes U. So FUL's
   * F-sticker becomes DFL's D-sticker. DFL is D[row 0, col 0]. That's
   * position 0 of D-strip if D-strip = col 0 top→bottom. Which is row 0,
   * col 0 = DFL. Good — F-strip pos 0 → D-strip pos 0.
   *
   * Continuing: D-strip pos 0 → B-strip pos 0. DFL's D-sticker → DBL's
   * B-sticker. But L-cw moves D→B in the strip-flow, meaning a sticker
   * at the D-left-col goes to the B-left-col... DFL cubie under L-cw
   * goes to D? Wait we said L-cw cubie cycle was U→F→D→B, so DFL → BDL =
   * DBL. The D-direction sticker on DFL becomes B-direction sticker on
   * DBL. DBL's B position = B[row n-1, ?]. B's col convention: col 0
   * touches R, col n-1 touches L. So DBL is B[row n-1, col n-1].
   *
   * D-strip pos 0 was at D[0,0]=DFL. After L-cw it's at B[n-1, n-1].
   * For B-strip to put pos 0 there, define B-strip at depth k = col
   * (n-1-k), bottom-to-top → that is rows (n-1)..0 at col n-1, so pos 0 =
   * B[n-1, n-1]. Good.
   *
   * Continuing: B-strip pos 0 → U-strip pos 0. DBL's B-sticker → BUL's
   * U-sticker. (Cubie DBL → BUL under L-cw.) BUL's U position = U[0, 0]
   * (since U row 0 = back, col 0 = left → back-left = BUL). For U-strip
   * pos 0 to be U[0,0], define U-strip at depth k = col k, top-to-bottom.
   * Pos 0 = U[0, 0]. Good.
   *
   * Cycle closing: U-strip pos 0 → F-strip pos 0. BUL's U-sticker → FUL's
   * F-sticker (cubie BUL → FUL under L-cw cubie cycle U→F? we said
   * U→F→D→B for L-cw, yes). FUL's F = F[0,0] = F-strip pos 0. Good.
   */
  L: {
    faces: ["F", "D", "B", "U"],
    strips: [
      (n, k) => col(n, k),
      // F top→bottom
      (n, k) => col(n, k),
      // D top→bottom
      (n, k) => colReversed(n, n - 1 - k),
      // B bottom→top
      (n, k) => col(n, k)
      // U top→bottom
    ]
  },
  /* -------------- F turn --------------
   * F-cw viewed from front. Adjacent strips: bottom row of U, left col of
   * R, top row of D, right col of L.
   *
   * Cubie cycle under F-cw: U→R→D→L (UFR → RDF → DFL → LUF → UFR).
   * Sticker-flow follows cubie-flow.
   *
   * Carefully: the strip on U is its bottom row (the row touching F).
   * U's row n-1 is the front row; col 0 = left. U[n-1, 0] = UFL,
   * U[n-1, n-1] = UFR. Read left-to-right.
   *
   * UFL cubie → LUF? No, F-cw: UFL → ULB? Wait, F-cw cubie cycle U→R→D→L:
   *   UFL is on U-strip (since it touches F). It goes from U to R. UFL →
   *   ?. F-cw rotates the front layer. Looking at F from the front, CW.
   *   UFL is at top-left of front face. CW rotation of front face:
   *   top-left → top-right → bottom-right → bottom-left → top-left.
   *   So UFL → UFR (cubie position-wise on the F-layer)... wait that's
   *   only the F-face stickers. The cubie UFL itself rotates around F:
   *   UFL → UFR? No. Looking at F from front, the four corners of F-layer
   *   are UFL, UFR, DFR, DFL (in CW order). F-cw cycles UFL → UFR →
   *   DFR → DFL → UFL. So cubie UFL goes to where UFR was.
   *
   * Hmm so F-cw cubie cycle on the F-LAYER corners is UFL→UFR→DFR→DFL.
   * That's what we expect.
   *
   * Sticker-wise on the SIDE faces: UFL's U-sticker (at U[n-1, 0]) goes
   * to UFR's R-sticker (at R[0, 0]). So U-strip pos 0 → R-strip pos 0
   * if we define them correspondingly.
   *
   * U-strip = bottom row of U = U[n-1, 0..n-1], read L→R. Pos 0 = U[n-1, 0]
   * = UFL.
   * R-strip = left col of R (the side touching F) = col 0. R's row 0 =
   * top, col 0 = left = side touching F. Read top→bottom: R[0..n-1, 0].
   * Pos 0 = R[0, 0] = UFR. Good — U[n-1,0] → R[0,0] under F-cw.
   *
   * Continuing: R[0,0]=UFR's R-sticker → D[0, n-1]=DFR's D-sticker (cubie
   * UFR → DFR). D[0, n-1] is row 0 (front), col n-1 (right). D-strip =
   * D's top row = D[0, 0..n-1]. To make pos 0 of D-strip be D[0, n-1] we
   * read D's top row RIGHT-TO-LEFT.
   *
   * Then D[0, n-1] → L[n-1, n-1]: DFR's D → DFL's L? No wait — F-cw cubie
   * UFR → DFR. So R-strip pos 0 (R[0,0]=UFR) moves to D-strip pos 0
   * (D[0, n-1]=DFR). Then D[0, n-1]=DFR cubie goes to DFL under next
   * F-cw application. DFR's D-sticker → DFL's L-sticker. L[?] for DFL.
   * L's col convention: col 0 = side touching B, col n-1 = side touching
   * F. So DFL's L-position = L[row n-1, col n-1]. To make L-strip pos 0
   * be L[n-1, n-1], read L's right col bottom-to-top: L[n-1..0, n-1].
   *
   * Then L[n-1, n-1] = DFL → U[n-1, 0] = UFL? cubie DFL → UFL? F-cw
   * applied 3 times to UFL gives DFL... let me re-verify. F-cw cubie
   * cycle: UFL → UFR → DFR → DFL → UFL. So 3rd application of F-cw to
   * UFL yields DFL, and 4th yields UFL again. So DFL → UFL. ✓ DFL's
   * L-sticker → UFL's U-sticker → U[n-1, 0] = pos 0. ✓
   */
  F: {
    faces: ["U", "R", "D", "L"],
    strips: [
      (n, k) => row(n, n - 1 - k),
      // U row (n-1-k) L→R
      (n, k) => col(n, k),
      // R col k T→B
      (n, k) => rowReversed(n, k),
      // D row k R→L
      (n, k) => colReversed(n, n - 1 - k)
      // L col (n-1-k) B→T
    ]
  },
  /* -------------- B turn --------------
   * B-cw viewed from behind. Cubie cycle: U→L→D→R.
   * U-strip = U's BACK row (row 0). U[0, 0..n-1] read L→R. Pos 0 = U[0,0] = UBL.
   * Cubie UBL → ?. B-cw rotates back layer CW (viewed from back). Back face
   * corners CW order viewed from BEHIND: UBR (top-left from behind),
   * UBL (top-right from behind), DBL (bottom-right), DBR (bottom-left).
   * Wait I need to be careful. From behind, F is far, B is close. Top is
   * top. When looking at B face from behind, what's left? Looking from
   * behind, your left is the cube's right (R). So from behind:
   *    top-left of B view = UBR
   *    top-right of B view = UBL
   *    bottom-right of B view = DBL
   *    bottom-left of B view = DBR
   * B-cw (from behind) corner cycle: UBR → UBL → DBL → DBR → UBR.
   *
   * So UBL cubie → DBL cubie. UBL's U-sticker → DBL's L-sticker.
   * UBL = U[0, 0]. DBL = L[?]. DBL's L-position = L[row n-1, col 0]
   * (L's col 0 = side touching B, row n-1 = bottom).
   * For L-strip pos 0 = L[n-1, 0], read L's left col bottom-to-top:
   * L[n-1..0, 0].
   *
   * Then DBL's L → DBR's D? cubie DBL → DBR. DBR's D = D[row n-1, col n-1].
   * For D-strip pos 0 = D[n-1, n-1], read D's bottom row R→L.
   *
   * Then DBR's D → UBR's R? cubie DBR → UBR. UBR's R = R[row 0, col n-1].
   * For R-strip pos 0 = R[0, n-1], read R's right col top-to-bottom:
   * R[0..n-1, n-1].
   *
   * Closure: UBR's R → UBL's U? cubie UBR → UBL → cycle complete. UBL's U
   * = U[0,0] = pos 0. ✓
   */
  B: {
    faces: ["U", "L", "D", "R"],
    strips: [
      (n, k) => row(n, k),
      // U row k L→R
      (n, k) => colReversed(n, k),
      // L col k B→T
      (n, k) => rowReversed(n, n - 1 - k),
      // D row (n-1-k) R→L
      (n, k) => col(n, n - 1 - k)
      // R col (n-1-k) T→B
    ]
  }
};
function applyOne(faces, n, mv) {
  const { face, amount, isRotation } = mv;
  let layers = mv.layers;
  if (isRotation) layers = n;
  const repeats = amount === 2 || amount === -2 ? 2 : 1;
  const dir = amount === 1 || amount === -2 ? 1 : amount === -1 ? -1 : 1;
  for (let rep = 0; rep < repeats; rep++) {
    if (layers >= 1) {
      rotateFace(faces[face], n, dir);
    }
    if (layers === n) {
      rotateFace(faces[oppositeFace(face)], n, dir === 1 ? -1 : 1);
    }
    const def = TURN_TABLES[face];
    for (let k = 0; k < layers; k++) {
      cycleFour(faces, n, def, k, dir);
    }
  }
}
function cycleFour(faces, n, def, k, dir) {
  const idx0 = def.strips[0](n, k);
  const idx1 = def.strips[1](n, k);
  const idx2 = def.strips[2](n, k);
  const idx3 = def.strips[3](n, k);
  const f0 = faces[def.faces[0]];
  const f1 = faces[def.faces[1]];
  const f2 = faces[def.faces[2]];
  const f3 = faces[def.faces[3]];
  const s0 = idx0.map((i) => f0[i]);
  const s1 = idx1.map((i) => f1[i]);
  const s2 = idx2.map((i) => f2[i]);
  const s3 = idx3.map((i) => f3[i]);
  if (dir === 1) {
    for (let i = 0; i < n; i++) f1[idx1[i]] = s0[i];
    for (let i = 0; i < n; i++) f2[idx2[i]] = s1[i];
    for (let i = 0; i < n; i++) f3[idx3[i]] = s2[i];
    for (let i = 0; i < n; i++) f0[idx0[i]] = s3[i];
  } else {
    for (let i = 0; i < n; i++) f3[idx3[i]] = s0[i];
    for (let i = 0; i < n; i++) f2[idx2[i]] = s3[i];
    for (let i = 0; i < n; i++) f1[idx1[i]] = s2[i];
    for (let i = 0; i < n; i++) f0[idx0[i]] = s1[i];
  }
}
function oppositeFace(f) {
  switch (f) {
    case "U":
      return "D";
    case "D":
      return "U";
    case "F":
      return "B";
    case "B":
      return "F";
    case "L":
      return "R";
    case "R":
      return "L";
  }
}
function applyMoves(faces, n, moves) {
  const out = cloneFaces(faces);
  for (const mv of moves) applyOne(out, n, mv);
  return out;
}
function applyScramble(n, scramble) {
  return applyMoves(solved(n), n, parseScramble(scramble));
}
var FACELET_ORDER = ["U", "R", "F", "D", "L", "B"];
function toFaceletString(f) {
  let out = "";
  for (const face of FACELET_ORDER) out += f[face].join("");
  return out;
}
function fromFaceletString(s) {
  if (s.length !== 54) return null;
  const counts = {};
  for (const ch of s) {
    if (!"URFDLB".includes(ch)) return null;
    counts[ch] = (counts[ch] ?? 0) + 1;
  }
  for (const face of FACELET_ORDER) if (counts[face] !== 9) return null;
  const out = solved(3);
  FACELET_ORDER.forEach((face, i) => {
    out[face] = s.slice(i * 9, i * 9 + 9).split("");
  });
  return out;
}

// third_party/cuberoot/core/packages/shared/src/cube-photo/scan.ts
var CANONICAL_RGB = {
  U: [238, 238, 238],
  R: [190, 30, 40],
  F: [25, 155, 75],
  D: [245, 215, 50],
  L: [245, 125, 25],
  B: [25, 80, 185]
};
function srgbToLinear(rgb) {
  return rgb.map((c) => {
    const v = Math.min(255, Math.max(0, c)) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
}
function linearToLab(rgb) {
  const [r, g, b] = rgb;
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = (t) => t > 216 / 24389 ? Math.cbrt(Math.max(0, t)) : 841 / 108 * t + 4 / 29;
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function srgbToLab(rgb) {
  return linearToLab(srgbToLinear(rgb));
}
function sampleGridColors(data, size, n, patch = 0.5) {
  const cell = size / n;
  const half = cell * patch / 2;
  const step = Math.max(1, Math.floor(half * 2 / 12));
  const out = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const cx = (c + 0.5) * cell;
      const cy = (r + 0.5) * cell;
      const rs = [], gs = [], bs = [];
      for (let y = Math.round(cy - half); y <= cy + half; y += step) {
        if (y < 0 || y >= size) continue;
        for (let x = Math.round(cx - half); x <= cx + half; x += step) {
          if (x < 0 || x >= size) continue;
          const p = (y * size + x) * 4;
          rs.push(data[p]);
          gs.push(data[p + 1]);
          bs.push(data[p + 2]);
        }
      }
      out.push(rs.length ? [median(rs), median(gs), median(bs)] : [0, 0, 0]);
    }
  }
  return out;
}
function median(xs) {
  xs.sort((a, b) => a - b);
  const mid = xs.length >> 1;
  return xs.length % 2 ? xs[mid] : Math.round((xs[mid - 1] + xs[mid]) / 2);
}

// third_party/cuberoot/core/packages/shared/src/cube-photo/recognize.ts
var COLOR_NAMES = {
  white: { zh: "\u767D", en: "White" },
  red: { zh: "\u7EA2", en: "Red" },
  green: { zh: "\u7EFF", en: "Green" },
  yellow: { zh: "\u9EC4", en: "Yellow" },
  orange: { zh: "\u6A59", en: "Orange" },
  blue: { zh: "\u84DD", en: "Blue" }
};
var COLOR_ORDER = Object.keys(COLOR_NAMES);
var STANDARD = { U: "white", R: "red", F: "green", D: "yellow", L: "orange", B: "blue" };
var COLOR_RGB = Object.fromEntries(Object.entries(STANDARD).map(([face, color]) => [color, CANONICAL_RGB[face]]));
var REFERENCES = COLOR_ORDER.map((color) => ({ color, lab: srgbToLab(COLOR_RGB[color]) }));
function hue(rgb) {
  const [r, g, b] = rgb, hi = Math.max(...rgb), span = hi - Math.min(...rgb);
  if (!span) return NaN;
  return (60 * (hi === r ? (g - b) / span : hi === g ? 2 + (b - r) / span : 4 + (r - g) / span) + 360) % 360;
}
function rankColors(lab, references = REFERENCES) {
  return references.map((ref) => ({ color: ref.color, distance: Math.hypot(
    0.4 * (lab[0] - ref.lab[0]),
    lab[1] - ref.lab[1],
    lab[2] - ref.lab[2]
  ) })).sort((a, b) => a.distance - b.distance);
}
function classify(rgb, references = REFERENCES, lab = srgbToLab(rgb)) {
  const ranked = rankColors(lab, references);
  const best = ranked[0], margin = ranked[1].distance - best.distance;
  const plausibleWhite = best.color !== "white" || Math.max(...rgb) > 80 && Math.hypot(lab[1], lab[2]) < 18;
  const warmPair = ranked.slice(0, 2).every((r) => r.color === "red" || r.color === "orange");
  return {
    rgb,
    color: best.color,
    margin,
    distance: best.distance,
    reliable: margin >= (warmPair ? 12 : 8) && best.distance < 48 && plausibleWhite,
    corrected: false,
    calibrated: false
  };
}
function classifyExposure(rgb) {
  const initial = classify(rgb), hi = Math.max(...rgb), lo = Math.min(...rgb);
  if (initial.reliable || hi < 40 || hi >= 100 || (hi - lo) / hi < 0.5) return initial;
  const linear = srgbToLinear(rgb);
  const gain = Math.min(12, srgbToLinear([180, 180, 180])[0] / Math.max(...linear));
  const lifted = classify(rgb, REFERENCES, linearToLab(linear.map((c) => c * gain)));
  return lifted.color !== "white" && lifted.reliable && lifted.margin >= 12 && lifted.distance <= 24 ? lifted : initial;
}
function classifyPhotoColors(colors) {
  const initial = colors.map(classifyExposure);
  const photoRefs = /* @__PURE__ */ new Map();
  for (const color of COLOR_ORDER) {
    const anchors = initial.filter((s) => s.color === color && s.reliable && s.margin >= 12);
    if (!anchors.length) continue;
    const median2 = (channel) => {
      const values = anchors.map((s) => s.rgb[channel]).sort((a, b) => a - b), mid = values.length >> 1;
      return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    };
    photoRefs.set(color, [median2(0), median2(1), median2(2)]);
  }
  const references = REFERENCES.map((ref) => ({ ...ref, lab: photoRefs.has(ref.color) ? srgbToLab(photoRefs.get(ref.color)) : ref.lab }));
  return initial.map((sample) => {
    if (sample.reliable) return sample;
    const adjusted = classify(sample.rgb, references);
    const plausible = rankColors(srgbToLab(sample.rgb)).slice(0, 2).some((r) => r.color === adjusted.color);
    const separated = adjusted.reliable || adjusted.color !== "white" && adjusted.margin >= 4 && adjusted.distance <= 0.65 * (adjusted.distance + adjusted.margin);
    const ref = photoRefs.get(adjusted.color);
    const gap = ref ? Math.abs(hue(sample.rgb) - hue(ref)) : Infinity;
    const hueAgrees = !["red", "orange"].includes(adjusted.color) || Math.min(gap, 360 - gap) <= 8;
    return separated && adjusted.distance <= 24 && ref && plausible && hueAgrees ? { ...adjusted, reliable: true, calibrated: true } : sample;
  });
}
function sampleFace(image, corners, face) {
  const h = homography(faceQuad(corners, face));
  if (!h) throw new Error("invalid-grid");
  const size = 90, rectified = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = project(h, (x + 0.5) / size, (y + 0.5) / size);
    const sx = Math.max(0, Math.min(image.width - 1, Math.round(p.x)));
    const sy = Math.max(0, Math.min(image.height - 1, Math.round(p.y)));
    const offset = (sy * image.width + sx) * 4;
    rectified.set(image.data.subarray(offset, offset + 4), (y * size + x) * 4);
  }
  return sampleGridColors(rectified, size, 3, 0.35);
}
var frames;
function standardColorFrames() {
  if (frames) return frames;
  frames = [];
  const seen = /* @__PURE__ */ new Set(), queue = [""];
  for (let i = 0; i < queue.length; i++) {
    const rotation = queue[i], state = applyScramble(3, rotation);
    const frame = Object.fromEntries(Object.keys(STANDARD).map((face) => [face, STANDARD[state[face][4]]]));
    const key = Object.values(frame).join();
    if (seen.has(key)) continue;
    seen.add(key);
    frames.push(frame);
    for (const move of ["x", "y", "z"]) queue.push(`${rotation} ${move}`);
  }
  return frames;
}
function permutations(values) {
  return values.length ? values.flatMap((v, i) => permutations(values.filter((_, j) => i !== j)).map((p) => [v, ...p])) : [[]];
}
var PERMUTATIONS = permutations([0, 1, 2, 3]);
var parity = (p) => p.reduce((sum, v, i) => sum + p.slice(i + 1).filter((w) => v > w).length, 0) % 2;
var solved2 = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: Array(12).fill(0) });
function lastLayerPieces(observed) {
  if (!/^[URFDLB?]{9}$/.test(observed.U) || !/^[URFDLB?]{3}$/.test(observed.F) || !/^[URFDLB?]{3}$/.test(observed.R) || observed.U[4] !== "U") return { corners: [], edges: [] };
  const measured = /* @__PURE__ */ new Map();
  for (const [start, colors] of [[0, observed.U], [18, observed.F], [9, observed.R]]) {
    [...colors].forEach((color, i) => {
      if (color !== "?") measured.set(start + i, color);
    });
  }
  const matches = (facelet, indices) => indices.slice(0, 4).flat().every((i) => !measured.has(i) || facelet[i] === measured.get(i));
  const corners = [], edges = [];
  for (const perm of PERMUTATIONS) {
    for (let code = 0; code < 27; code++) {
      const c = solved2(), first = [code % 3, Math.floor(code / 3) % 3, Math.floor(code / 9)];
      c.cp.splice(0, 4, ...perm);
      c.co.splice(0, 4, ...first, (3 - first.reduce((a, b) => a + b, 0) % 3) % 3);
      if (matches(cubieToFacelet(c), CORNER_FACELET)) corners.push(c);
    }
    for (let code = 0; code < 8; code++) {
      const c = solved2(), first = [code & 1, code >> 1 & 1, code >> 2 & 1];
      c.ep.splice(0, 4, ...perm);
      c.eo.splice(0, 4, ...first, first.reduce((a, b) => a ^ b, 0));
      if (matches(cubieToFacelet(c), EDGE_FACELET)) edges.push(c);
    }
  }
  return { corners, edges };
}
function completeLastLayer(observed, limit = Infinity) {
  const { corners, edges } = lastLayerPieces(observed), results = [];
  for (const c of corners) for (const e of edges) {
    if (parity(c.cp) !== parity(e.ep)) continue;
    const facelet = cubieToFacelet({ cp: c.cp, co: c.co, ep: e.ep, eo: e.eo });
    if (validateFacelet(facelet) === null) results.push(facelet);
    if (results.length >= limit) return results;
  }
  return results;
}
function recognizePhoto(image, corners, corrections = {}, front) {
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1 || image.data.length !== image.width * image.height * 4) throw new Error("invalid-pixels");
  const top = sampleFace(image, corners, "top"), left = sampleFace(image, corners, "left"), right = sampleFace(image, corners, "right");
  const classified = classifyPhotoColors([...top, ...left.slice(0, 3), ...right.slice(0, 3), left[4], right[4]]);
  const samples = classified.slice(0, 15).map((sample, i) => corrections[i] ? { ...sample, color: corrections[i], reliable: true, corrected: true } : sample);
  const centers = { F: classified[15], R: classified[16] };
  const anchor = (s) => s.reliable && (s.margin >= 12 || s.calibrated && s.distance <= 12);
  if (!samples[4].reliable) return { samples, centers, candidates: [], status: "uncertain-colors" };
  const possibleFrames = standardColorFrames().filter((frame) => frame.U === samples[4].color && (front ? frame.F === front : (!anchor(centers.F) || frame.F === centers.F.color) && (!anchor(centers.R) || frame.R === centers.R.color)));
  const cornerIndices = /* @__PURE__ */ new Set([0, 2, 6, 8, 9, 11, 12, 14]);
  const opposite = standardColorFrames().find((frame) => frame.U === samples[4].color).D;
  const impossible = samples.flatMap((s, i) => cornerIndices.has(i) && !s.corrected && s.color === opposite ? [i] : []);
  const measured = samples.map((s, i) => impossible.length === 1 && impossible[0] === i ? { ...s, reliable: false } : s);
  const observed = (frame, cells, cornersOnly = false) => {
    const toFace = (start, end) => cells.slice(start, end).map((s, j) => {
      const i = start + j;
      if (i === 4) return "U";
      if (!s.reliable || cornersOnly && !cornerIndices.has(i)) return "?";
      return Object.keys(frame).find((f) => frame[f] === s.color);
    }).join("");
    return { U: toFace(0, 9), F: toFace(9, 12), R: toFace(12, 15) };
  };
  const candidateLimit = 128;
  const completions = possibleFrames.flatMap((frame) => completeLastLayer(observed(frame, measured), candidateLimit + 1).map((facelet) => ({ facelet, frame })));
  const overflow = completions.length > candidateLimit;
  const candidates = overflow ? [] : completions;
  const infer = (facelet, frame, cells, cornersOnly = false) => cells.map((s, i) => {
    if (s.reliable || cornersOnly && !cornerIndices.has(i)) return s;
    const index = i < 9 ? i : i < 12 ? i + 9 : i - 3;
    return { ...s, observedColor: s.color, color: frame[facelet[index]], inferred: true };
  });
  if (candidates.length === 1) return { samples: infer(candidates[0].facelet, candidates[0].frame, measured), centers, candidates, status: "ok" };
  if (candidates.length > 1) return { samples: measured, centers, candidates, status: "partial" };
  const cornerCandidates = standardColorFrames().filter((frame) => (!front || frame.F === front) && (!anchor(centers.R) || frame.R === centers.R.color)).flatMap((frame) => {
    const cells = frame.U === samples[4].color ? measured : samples;
    return lastLayerPieces(observed(frame, cells, true)).corners.map((c) => ({ cp: c.cp.slice(0, 4), co: c.co.slice(0, 4), frame }));
  });
  if (cornerCandidates.length === 1) {
    const c = cornerCandidates[0], cube = solved2();
    cube.cp.splice(0, 4, ...c.cp);
    cube.co.splice(0, 4, ...c.co);
    return {
      samples: infer(cubieToFacelet(cube), c.frame, c.frame.U === samples[4].color ? measured : samples, true),
      centers,
      candidates: [],
      cornerCandidates,
      status: "corners-only"
    };
  }
  return { samples: measured, centers, candidates, status: measured.some((s) => !s.reliable) ? "uncertain-colors" : overflow || cornerCandidates.length ? "ambiguous" : "invalid" };
}

// third_party/cuberoot/core/packages/shared/src/alg_catalog.ts
var ALG_CATALOG = {
  "2x2": [
    { slug: "ortega-oll", scd: "OrtegaOLL", short: "OLL", en: "Ortega OLL", zh: "Ortega OLL", umbrella: true },
    { slug: "ortega-pbl", scd: "OrtegaPBL", short: "PBL", en: "Ortega PBL", zh: "Ortega PBL", umbrella: true },
    { slug: "cll", scd: "CLL", en: "CLL", zh: "CLL", umbrella: true },
    { slug: "eg1", scd: "EG1", en: "EG1", zh: "EG1", umbrella: true },
    { slug: "eg2", scd: "EG2", en: "EG2", zh: "EG2", umbrella: true },
    { slug: "leg1", scd: "", en: "LEG1", zh: "LEG1", umbrella: true },
    { slug: "tcll-plus", scd: "", en: "TCLL+", zh: "TCLL+", umbrella: true },
    { slug: "tcll-minus", scd: "", en: "TCLL-", zh: "TCLL-", umbrella: true },
    { slug: "ls1", scd: "", en: "LS1", zh: "LS1", umbrella: true },
    { slug: "ls2", scd: "", en: "LS2", zh: "LS2", umbrella: true },
    { slug: "ls3", scd: "", en: "LS3", zh: "LS3", umbrella: true },
    { slug: "ls4", scd: "", en: "LS4", zh: "LS4", umbrella: true },
    { slug: "ls5", scd: "", en: "LS5", zh: "LS5", umbrella: true },
    { slug: "ls6", scd: "", en: "LS6", zh: "LS6", umbrella: true },
    { slug: "ls7", scd: "", en: "LS7", zh: "LS7", umbrella: true },
    { slug: "ls8", scd: "", en: "LS8", zh: "LS8", umbrella: true },
    { slug: "ls9", scd: "", en: "LS9", zh: "LS9", umbrella: true },
    { slug: "teg2-plus", scd: "", en: "TEG2+", zh: "TEG2+", umbrella: true }
  ],
  "3x3": [
    { slug: "f2l", scd: "F2L", en: "F2L", zh: "F2L" },
    { slug: "adv-f2l", scd: "AdvancedF2L", en: "Advanced F2L", zh: "\u975E\u6807F2L" },
    {
      slug: "psf2l",
      scd: "",
      en: "Pseudoslotting",
      zh: "\u4F2A\u69FD",
      intro: {
        en: "Temporarily misalign the D layer, insert a mismatched corner and edge as a normal F2L pair, then restore D. This advanced double-keyhole technique solves pieces from two slots together and is especially useful for the last two slots, pseudo X-crosses and FMC.",
        zh: "\u5148\u6682\u65F6\u9519\u5F00 D \u5C42\uFF0C\u628A\u4E0D\u5C5E\u4E8E\u540C\u4E00\u69FD\u7684\u89D2\u5757\u548C\u68F1\u5757\u5F53\u4F5C\u666E\u901A F2L \u5BF9\u63D2\u5165\uFF0C\u518D\u590D\u539F D \u5C42\u3002\u8FD9\u662F\u4E00\u79CD\u8FDB\u9636\u7684\u201C\u53CC\u9501\u5B54\u201D\u6280\u5DE7\uFF0C\u53EF\u540C\u65F6\u5904\u7406\u4E24\u4E2A\u69FD\u7684\u5757\uFF0C\u5E38\u7528\u4E8E\u6700\u540E\u4E24\u69FD\u3001\u4F2A\u62D3\u5C55\u5341\u5B57\u4E0E\u6700\u5C11\u6B65\u3002"
      }
    },
    {
      slug: "2-look-oll",
      scd: "",
      en: "2 Look OLL",
      zh: "2 \u6B65 OLL",
      intro: {
        en: "Orient the last layer in two passes: edges first, then corners.",
        zh: "\u5206\u4E24\u6B65\u5B8C\u6210\u9876\u5C42\u671D\u5411\uFF1A\u5148\u68F1\u5757\uFF0C\u540E\u89D2\u5757\u3002"
      }
    },
    { slug: "oll", scd: "OLL", en: "OLL", zh: "OLL" },
    {
      slug: "2-look-pll",
      scd: "",
      en: "2 Look PLL",
      zh: "2 \u6B65 PLL",
      intro: {
        en: "Permute the last layer in two passes: corners first, then edges.",
        zh: "\u5206\u4E24\u6B65\u5B8C\u6210\u9876\u5C42\u6392\u5217\uFF1A\u5148\u89D2\u5757\uFF0C\u540E\u68F1\u5757\u3002"
      }
    },
    { slug: "pll", scd: "PLL", en: "PLL", zh: "PLL" },
    /* ZBLS / ZBLL(以及页面上紧跟其后的 LSLL)是 CFOP 之后最常练的大套,顶到 PLL 后面免得埋在长尾里 */
    { slug: "zbls", scd: "ZBLS", en: "ZBLS", zh: "ZBLS", umbrella: true },
    { slug: "zbll", scd: "ZBLL", en: "ZBLL", zh: "ZBLL", umbrella: true },
    { slug: "coll", scd: "COLL", en: "COLL", zh: "COLL", umbrella: true },
    { slug: "wv", scd: "WV", en: "WV", zh: "WV" },
    {
      slug: "2-look-cmll",
      scd: "",
      en: "2 Look CMLL",
      zh: "2 \u6B65 CMLL",
      intro: {
        en: "Solve Roux last-layer corners in two passes: orient them first, then permute them.",
        zh: "\u628A\u6865\u5F0F\u9876\u5C42\u89D2\u5757\u5206\u4E24\u6B65\u5B8C\u6210\uFF1A\u5148\u8C03\u6574\u671D\u5411\uFF0C\u518D\u5B8C\u6210\u6392\u5217\u3002"
      }
    },
    { slug: "cmll", scd: "CMLL", en: "CMLL", zh: "CMLL" },
    {
      slug: "oh-cmll",
      scd: "",
      en: "OH CMLL",
      zh: "\u5355\u624B CMLL",
      intro: {
        en: "CMLL algorithms selected for one-handed Roux solves.",
        zh: "\u4E3A\u5355\u624B\u6865\u5F0F\u8FD8\u539F\u6311\u9009\u7684 CMLL \u516C\u5F0F\u3002"
      }
    },
    { slug: "sbls", scd: "SBLS", en: "SBLS", zh: "SBLS" },
    { slug: "eo4a", scd: "EO4A", en: "LSE EO (4a)", zh: "LSE \u68F1\u671D\u5411 (4a)" },
    {
      slug: "lse-eolr",
      scd: "",
      en: "LSE EOLR",
      zh: "LSE EOLR",
      intro: {
        en: "Combine Roux LSE edge orientation with placing the UL and UR edges.",
        zh: "\u5728\u6865\u5F0F LSE \u4E2D\u540C\u65F6\u5B8C\u6210\u68F1\u5757\u671D\u5411\uFF0C\u5E76\u653E\u7F6E UL \u4E0E UR \u68F1\u5757\u3002"
      }
    },
    { slug: "anti-pll", scd: "AntiPLL", en: "Anti PLL", zh: "Anti PLL" },
    { slug: "sv", scd: "SV", en: "SV", zh: "SV" },
    { slug: "ell", scd: "ELL", en: "ELL", zh: "ELL" },
    { slug: "fruf", scd: "FRUF", en: "F <R,U> F'", zh: "F <R,U> F'" },
    { slug: "cls", scd: "CLS", en: "CLS", zh: "CLS" },
    { slug: "vls", scd: "VLS", en: "VLS", zh: "VLS", umbrella: true },
    { slug: "ollcp", scd: "OLLCP", en: "OLLCP", zh: "OLLCP", umbrella: true },
    { slug: "1lll", scd: "1LLL", en: "1LLL", zh: "1LLL", umbrella: true }
  ],
  "4x4": [
    { slug: "oll-parity", scd: "OLLParity", en: "OLL Parity", zh: "OLL Parity" },
    { slug: "pll-parity", scd: "PLLParity", en: "PLL Parity", zh: "PLL Parity" }
  ],
  "5x5": [
    { slug: "l2e", scd: "L2E", en: "Last Two Edges", zh: "Last Two Edges (L2E)" },
    { slug: "l2c", scd: "L2C", en: "Last Two Centers", zh: "Last Two Centers (L2C)" }
  ],
  "sq1": [
    { slug: "cs", scd: "SQ1CS", short: "CS", en: "Cube Shape", zh: "\u590D\u5F62" },
    {
      slug: "csp",
      scd: "SQ1CSP",
      short: "CSP",
      en: "Cubeshape Parity",
      zh: "\u590D\u5F62\u5947\u5076",
      intro: {
        en: "Detect and correct Square-1 parity during cubeshape; the parity check can be done during inspection.",
        zh: "\u5728\u590D\u5F62\u9636\u6BB5\u5224\u65AD\u5E76\u4FEE\u6B63 Square-1 \u5947\u5076\uFF1B\u5947\u5076\u68C0\u67E5\u53EF\u4EE5\u5728\u89C2\u5BDF\u9636\u6BB5\u5B8C\u6210\u3002"
      }
    },
    { slug: "co", scd: "SQ1CO", short: "CO", en: "Corner Orientation", zh: "\u89D2\u5757\u671D\u5411" },
    { slug: "eo", scd: "SQ1EO", short: "EO", en: "Edge Orientation", zh: "\u68F1\u5757\u671D\u5411" },
    { slug: "cp", scd: "SQ1CP", short: "CP", en: "Corner Permutation", zh: "\u89D2\u5757\u6392\u5217" },
    { slug: "ep", scd: "SQ1EP", short: "EP", en: "Edge Permutation", zh: "\u68F1\u5757\u6392\u5217" },
    {
      slug: "obl",
      scd: "SQ1OBL",
      short: "OBL",
      en: "Orientation of Both Layers",
      zh: "\u53CC\u5C42\u8272\u5411",
      intro: {
        en: "Solve the orientation of both layers while preserving cubeshape.",
        zh: "\u5728\u4FDD\u6301\u590D\u5F62\u7684\u540C\u65F6\u5B8C\u6210\u4E0A\u4E0B\u4E24\u5C42\u8272\u5411\u3002"
      }
    },
    {
      slug: "pbl",
      scd: "",
      short: "PBL",
      en: "Permutation of Both Layers",
      zh: "\u53CC\u5C42\u6392\u5217",
      umbrella: true,
      intro: {
        en: "Solve the permutation of both layers after restoring cubeshape and orientation.",
        zh: "\u5728\u5B8C\u6210\u590D\u5F62\u4E0E\u53CC\u5C42\u8272\u5411\u540E\uFF0C\u6392\u5217\u4E0A\u4E0B\u4E24\u5C42\u7684\u5757\u3002"
      }
    },
    { slug: "parity", scd: "SQ1Parity", short: "Parity", en: "Parity", zh: "Parity" }
  ],
  "megaminx": [
    { slug: "full-pll", scd: "", short: "Full PLL", en: "Full PLL", zh: "Full PLL" },
    { slug: "eo", scd: "MegaminxEO", en: "Edge Orientation", zh: "\u68F1\u5757\u671D\u5411 (EO)" },
    { slug: "co", scd: "MegaminxCO", en: "Corner Orientation", zh: "\u89D2\u5757\u671D\u5411 (CO)" },
    { slug: "ep", scd: "MegaminxEP", en: "Edge Permutation", zh: "\u68F1\u5757\u6392\u5217 (EP)" },
    { slug: "cp", scd: "MegaminxCP", en: "Corner Permutation", zh: "\u89D2\u5757\u6392\u5217 (CP)" }
  ],
  "pyraminx": [
    { slug: "l3e", scd: "L3E", en: "Last 3 Edges", zh: "Last 3 Edges (L3E)" },
    { slug: "l4e", scd: "L4E", en: "Last 4 Edges", zh: "Last 4 Edges (L4E)" }
  ],
  "skewb": [
    { slug: "sarahs-advanced", scd: "SarahsAdvanced", en: "Sarah's Advanced", zh: "Sarah's Advanced" }
  ],
  "fto": [
    { slug: "pf", scd: "", short: "PF", en: "Pair Formation", zh: "\u914D\u5BF9\u6210\u5F62" },
    { slug: "tl", scd: "", short: "TL", en: "Top Layer", zh: "\u9876\u5C42" },
    { slug: "lt", scd: "", short: "LT", en: "Last Triangles", zh: "\u6700\u540E\u4E09\u89D2" },
    { slug: "tcp", scd: "", short: "TCP", en: "Triangle Combination and Permutation", zh: "\u4E09\u89D2\u7EC4\u5408\u4E0E\u6392\u5217" },
    { slug: "1l3t", scd: "", short: "1L3T", en: "One-Look Last Three Triangles", zh: "\u4E00\u6B65\u6700\u540E\u4E09\u89D2" }
  ]
};

// third_party/cuberoot/core/packages/shared/src/sq1_shapes.ts
var SQ1_SHAPES = [
  { id: "four-four", drawId: "44", sourceName: "4-4", name: "4-4", pattern: "eceeeeceee", drawPattern: "eeceeeecee" },
  { id: "five-three", drawId: "53", sourceName: "5-3", name: "5-3", pattern: "eceeeeecee", drawPattern: "eeceeeceee" },
  { id: "six-two", drawId: "62", sourceName: "6-2", name: "6-2", pattern: "ceeeeeecee", drawPattern: "eeeceeceee" },
  { id: "seven-one", drawId: "71", sourceName: "7-1", name: "7-1", pattern: "ceeeeeeece", drawPattern: "eeececeeee" },
  { id: "eight", drawId: "8", sourceName: "8", name: "8", pattern: "ceeeeeeeec", drawPattern: "eeeecceeee" },
  { id: "two-two-two", drawId: "222", sourceName: "2-2-2", name: "2-2-2", pattern: "eeceeceec", drawPattern: "ceeceecee" },
  { id: "three-three", drawId: "33", sourceName: "3-3", name: "3-3", pattern: "eecceeece", drawPattern: "eeeceeecc" },
  { id: "three-two-one", drawId: "321", sourceName: "3-2-1", name: "3-2-1", pattern: "eeeceecec", drawPattern: "ececeeece" },
  { id: "three-one-two", drawId: "312", sourceName: "3-1-2", name: "3-1-2", pattern: "ceeceeece", drawPattern: "eeececeec" },
  { id: "left-four-two", drawId: "42l", sourceName: "Left 4-2", name: "L 4-2", pattern: "ceeeeceec", drawPattern: "ceecceeee" },
  { id: "right-four-two", drawId: "42r", sourceName: "Right 4-2", name: "R 4-2", pattern: "ceeceeeec", drawPattern: "eeeecceec" },
  { id: "four-one-one", drawId: "411", sourceName: "4-1-1", name: "4-1-1", pattern: "eceeeecec", drawPattern: "ecececeee" },
  { id: "left-five-one", drawId: "51l", sourceName: "Left 5-1", name: "L 5-1", pattern: "ceeeeecec", drawPattern: "ececceeee" },
  { id: "right-five-one", drawId: "51r", sourceName: "Right 5-1", name: "R 5-1", pattern: "ceceeeeec", drawPattern: "eeeeccece" },
  { id: "six", drawId: "6", sourceName: "6", name: "6", pattern: "ceeeeeecc", drawPattern: "eeccceeee" },
  { id: "square", drawId: "square", sourceName: "Square", name: "Square", pattern: "cececece", drawPattern: "ecececec" },
  { id: "kite", drawId: "kite", sourceName: "Kite", name: "Kite", pattern: "ceceecec", drawPattern: "ececcece" },
  { id: "barrel", drawId: "barrel", sourceName: "Barrel", name: "Barrel", pattern: "ceecceec", drawPattern: "ceecceec" },
  { id: "shield", drawId: "shield", sourceName: "Shield", name: "Shield", pattern: "eeccceec", drawPattern: "eeccceec" },
  { id: "left-fist", drawId: "left-fist", sourceName: "Left fist", name: "L fist", pattern: "cececeec", drawPattern: "ceeccece" },
  { id: "right-fist", drawId: "right-fist", sourceName: "Right fist", name: "R fist", pattern: "ceececec", drawPattern: "ececceec" },
  { id: "left-pawn", drawId: "left-paw", sourceName: "Left pawn", name: "L pawn", pattern: "cceeecec", drawPattern: "ececccee" },
  { id: "right-pawn", drawId: "right-paw", sourceName: "Right pawn", name: "R pawn", pattern: "ceceeecc", drawPattern: "eecccece" },
  { id: "mushroom", drawId: "mushroom", sourceName: "Mushroom", name: "Mushroom", pattern: "cceeecce", drawPattern: "ecceccee" },
  { id: "scallop", drawId: "scallop", sourceName: "Scallop", name: "Scallop", pattern: "cceeeecc", drawPattern: "eeccccee" },
  { id: "paired-edges", drawId: "twins", sourceName: "Paired edges", name: "Paired edges", pattern: "cccccee", drawPattern: "cceeccc" },
  { id: "perpendicular-edges", drawId: "l", sourceName: "Perpendicular edges", name: "Perpendicular edges", pattern: "ccccece", drawPattern: "cececcc" },
  { id: "parallel-edges", drawId: "i", sourceName: "Parallel edges", name: "Parallel edges", pattern: "cccecce", drawPattern: "ecceccc" },
  { id: "star", drawId: "star", sourceName: "Star", name: "Star", pattern: "cccccc", drawPattern: "cccccc" }
];
var SQ1_SHAPE_NAMES = SQ1_SHAPES.map((shape) => shape.name);
function displaySq1ShapeName(name) {
  return name.trim().replace(/\bLeft\b/gi, "L").replace(/\bRight\b/gi, "R").replace(/\bMuffin\b/gi, "Mushroom").replace(/\bPawns?\b|\bPaw\b/gi, "pawn").replace(/\bFist\b/gi, "fist").replace(/\bPaired Edges\b/gi, "Paired edges").replace(/\bPerpendicular Edges\b/gi, "Perpendicular edges").replace(/\bParallel Edges\b/gi, "Parallel edges").replace(/\bPair\b/gi, "Paired edges");
}

// third_party/cuberoot/core/packages/shared/src/recon/alg_case_display.ts
var OLL_NAME_BY_NUMBER = {
  1: "DH",
  2: "DPi",
  3: "DS+",
  4: "DS-",
  5: "O+",
  6: "O-",
  7: "N+",
  8: "N-",
  9: "Y-",
  10: "Y+",
  11: "M+",
  12: "M-",
  13: "J+",
  14: "J-",
  15: "L+",
  16: "L-",
  17: "DL",
  18: "DU",
  19: "DT",
  20: "X",
  21: "H",
  22: "Pi",
  23: "U",
  24: "T",
  25: "L",
  26: "S-",
  27: "S+",
  28: "A",
  29: "F+",
  30: "F-",
  31: "Q-",
  32: "Q+",
  33: "T2",
  34: "C1",
  35: "K1",
  36: "W-",
  37: "K2",
  38: "W+",
  39: "Z-",
  40: "Z+",
  41: "G-",
  42: "G+",
  43: "P-",
  44: "P+",
  45: "T1",
  46: "C3",
  47: "V-",
  48: "V+",
  49: "R+",
  50: "R-",
  51: "I2",
  52: "I3",
  53: "E-",
  54: "E+",
  55: "I4",
  56: "I1",
  57: "B"
};
var PLL_RENAME = {
  Aa: "A+",
  Ab: "A-",
  Ua: "U-",
  Ub: "U+",
  Ja: "L",
  Jb: "J"
};
function ollNumber(name) {
  const m = /^OLL\s+(\d+)$/.exec(name.trim());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 57 ? n : null;
}
function displayOllName(name) {
  const n = ollNumber(name);
  if (n == null) return name;
  const en = OLL_NAME_BY_NUMBER[n];
  return en ? `${en} (${n})` : name;
}
function displayPllName(name) {
  const key = name.trim();
  const renamed = PLL_RENAME[key];
  return renamed ? `${renamed} (${key})` : name;
}
function ollCommentName(name) {
  const n = ollNumber(name);
  if (n == null) return name.trim();
  return OLL_NAME_BY_NUMBER[n] ?? name.trim();
}
var ZBLL_GROUP_RENAME = { S: "S+", AS: "S-" };
function displayZbllName(name) {
  const m = /^ZBLL\s+(AS|S)\s+(\d+)$/.exec(name.trim());
  if (!m) return name;
  const renamed = ZBLL_GROUP_RENAME[m[1]];
  return renamed ? `ZBLL ${renamed}${m[2]}` : name;
}
function displayCollName(name) {
  const m = /^(?:(?:CLL|EG1|EG2|LEG-?1)\s+)?(AS|Anti[ -]Sune|Sune|S|L|U|T|Pi|H)(?:\s+(\d+))?$/.exec(name.trim());
  if (!m) return name;
  const group = m[1] === "Sune" ? "S" : /^Anti[ -]Sune$/.test(m[1]) ? "AS" : m[1];
  return `${ZBLL_GROUP_RENAME[group] ?? group}${m[2] ?? ""}`;
}
function display2x2LsName(name) {
  return name.replace(/^LS-([1-9])(?=\s|$)/, "LS$1");
}
function displaySq1CsName(name) {
  return displaySq1ShapeName(name);
}
function displayAlgCaseName(puzzle, set, name) {
  if (puzzle === "2x2" && ["cll", "eg1", "eg2", "leg1"].includes(set) || puzzle === "3x3" && set === "coll") name = displayCollName(name);
  name = name.replace(/\b(anti[\s_-]*sune|sune)\b/gi, (token) => /^anti/i.test(token) ? "S-" : "S+");
  if (puzzle === "2x2" && /^ls[1-9]$/.test(set)) return display2x2LsName(name);
  if (puzzle === "sq1" && (set === "cs" || set === "csp" || set === "obl")) return displaySq1CsName(name);
  if (puzzle === "sq1" && set === "ep") return name.replace(/\bU([ab])\b/gi, (_, variant) => variant.toLowerCase() === "a" ? "U+" : "U-");
  if (puzzle === "3x3" && set === "oll") return displayOllName(name);
  if (puzzle === "3x3" && set === "pll") return displayPllName(name);
  if (puzzle === "3x3" && set === "zbll") return displayZbllName(name);
  if (puzzle === "3x3" && set === "coll") return displayCollName(name);
  return name;
}
function primaryCaseName(puzzle, set, c) {
  let name = displayAlgCaseName(puzzle, set, c.meta?.ollcp || c.name).trim();
  const meta = ALG_CATALOG[puzzle]?.find((entry) => entry.slug === set);
  const prefixes = [set, meta?.en, meta?.zh, meta?.short, meta?.scd].filter((prefix) => Boolean(prefix)).sort((a, b) => b.length - a.length);
  for (const prefix of prefixes) {
    if (name.toUpperCase().startsWith(prefix.toUpperCase()) && /^[\s-]/.test(name.slice(prefix.length))) {
      const shortName = name.slice(prefix.length).replace(/^[\s-]+/, "");
      if (shortName) {
        name = shortName;
        break;
      }
    }
  }
  const compact = name.replace(/^([A-Za-z][A-Za-z0-9+-]*)\s+(\d+)$/, "$1$2");
  return /^[a-z]+$/i.test(set) && compact.toLowerCase().startsWith(set.toLowerCase()) && /^\d+$/.test(compact.slice(set.length)) ? compact.slice(set.length) : compact;
}

// third_party/cuberoot/core/packages/shared/src/string-utils.ts
function trimTrailingCharacter(value, character) {
  let end = value.length;
  while (end > 0 && value[end - 1] === character) end--;
  return value.slice(0, end);
}

// third_party/cuberoot/core/packages/shared/src/recon/alg_case_link.ts
function slugifyCasePart(s) {
  const src = s.trim().toLowerCase();
  let out = src.replace(/\s+/g, "-").replace(/[^a-z0-9+-]+/g, "-");
  if (!src.startsWith("-")) out = out.replace(/^-+/, "");
  if (!src.endsWith("-")) out = trimTrailingCharacter(out, "-");
  return out;
}
function legacySlugifyCasePart(s) {
  return trimTrailingCharacter(s.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9+-]+/g, "-").replace(/^-+/, ""), "-");
}
function caseSlugSource(set, c) {
  const mark = c.meta?.ollcp;
  if (mark) {
    const prefix = `${set.toUpperCase()}-`;
    return mark.startsWith(prefix) ? mark.slice(prefix.length) : mark;
  }
  if (set === "oll") return ollCommentName(c.name);
  return c.name;
}
function caseSlugBase(set, c) {
  return slugifyCasePart(caseSlugSource(set, c));
}
function buildCaseSlugMap(cases, set) {
  const bases = cases.map((c) => caseSlugBase(set, c));
  const count = /* @__PURE__ */ new Map();
  for (const b of bases) count.set(b, (count.get(b) ?? 0) + 1);
  const byId = /* @__PURE__ */ new Map();
  const bySlug = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  cases.forEach((c, i) => {
    let slug = bases[i];
    if ((count.get(slug) ?? 0) > 1) {
      const top = slugifyCasePart((c.subgroup || "").split("/", 1)[0] || "");
      slug = top ? `${top}-${bases[i]}` : bases[i];
    }
    if (used.has(slug)) {
      let n = 2;
      let cand = `${slug}-${n}`;
      while (used.has(cand)) cand = `${slug}-${++n}`;
      slug = cand;
    }
    used.add(slug);
    bySlug.set(slug, c);
    if (c.id != null) byId.set(c.id, slug);
  });
  cases.forEach((c) => {
    const legacy = legacySlugifyCasePart(caseSlugSource(set, c));
    if (legacy && !bySlug.has(legacy)) bySlug.set(legacy, c);
  });
  return { byId, bySlug };
}
function algCaseDetailHref(puzzle, set, slug) {
  return `/alg/${puzzle}/${set}/${slug}`;
}

// third_party/cuberoot/core/packages/shared/src/timer/reconstruct/cfop-detect.ts
function isCross(faces) {
  const { D, F, R, B, L } = faces;
  const cD = D[4], cF = F[4], cR = R[4], cB = B[4], cL = L[4];
  return D[1] === cD && F[7] === cF && // DF edge
  D[5] === cD && R[7] === cR && // DR edge
  D[7] === cD && B[7] === cB && // DB edge
  D[3] === cD && L[7] === cL;
}
function isF2l(faces) {
  if (!isCross(faces)) return false;
  const { D, F, R, B, L } = faces;
  const cD = D[4], cF = F[4], cR = R[4], cB = B[4], cL = L[4];
  const cornersOk = D[0] === cD && F[6] === cF && L[8] === cL && D[2] === cD && F[8] === cF && R[6] === cR && D[8] === cD && B[6] === cB && R[8] === cR && D[6] === cD && B[8] === cB && L[6] === cL;
  if (!cornersOk) return false;
  return F[5] === cF && R[3] === cR && R[5] === cR && B[3] === cB && B[5] === cB && L[3] === cL && L[5] === cL && F[3] === cF;
}
function isOll(faces) {
  if (!isF2l(faces)) return false;
  const { U } = faces;
  const cU = U[4];
  for (let i = 0; i < 9; i++) if (U[i] !== cU) return false;
  return true;
}
function isSolved(faces) {
  return facesUniform(faces.U) && facesUniform(faces.D) && facesUniform(faces.F) && facesUniform(faces.R) && facesUniform(faces.B) && facesUniform(faces.L);
}
function facesUniform(arr) {
  const c = arr[0];
  for (let i = 1; i < arr.length; i++) if (arr[i] !== c) return false;
  return true;
}

// third_party/cuberoot/core/packages/shared/src/timer/reconstruct/steps.ts
var SOLVED_FACELETS = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
var STEPS = {
  cross: { mask: "----U--------R--R-----F--F--D-DDD-D-----L--L-----B--B-", axes: 6 },
  f2l: { mask: "----U-------RRRRRR---FFFFFFDDDDDDDDD---LLLLLL---BBBBBB", axes: 6 },
  oll: { mask: "UUUUUUUUU---RRRRRR---FFFFFFDDDDDDDDD---LLLLLL---BBBBBB", axes: 6 },
  // Ours, not upstream's: F2L plus last-layer CORNERS oriented, edges free.
  // The exact complement of `eoll` on the U face, and the finish line for the
  // last-slot sets that orient corners only (CLS) — csTimer has no mask for it
  // because csTimer has no alg library to drill those from.
  ocll: { mask: "U-U-U-U-U---RRRRRR---FFFFFFDDDDDDDDD---LLLLLL---BBBBBB", axes: 6 },
  eoll: { mask: "-U-UUU-U----RRRRRR---FFFFFFDDDDDDDDD---LLLLLL---BBBBBB", axes: 6 },
  cpll: { mask: "UUUUUUUUUr-rRRRRRRf-fFFFFFFDDDDDDDDDl-lLLLLLLb-bBBBBBB", axes: 6 },
  cll: { mask: "U-U-U-U-Ur-rRRRRRRf-fFFFFFFDDDDDDDDDl-lLLLLLLb-bBBBBBB", axes: 6 },
  fb: { mask: "---------------------F--F--D--D--D-----LLLLLL-----B--B", axes: 24 },
  sb: { mask: "------------RRRRRR---F-FF-FD-DD-DD-D---LLLLLL---B-BB-B", axes: 24 },
  cmll: { mask: "U-U---U-Ur-rRRRRRRf-fF-FF-FD-DD-DD-Dl-lLLLLLLb-bB-BB-B", axes: 24 },
  // Fully solved needs no rotation sweep: "every face uniform" is the same
  // statement however you hold it.
  solved: { mask: SOLVED_FACELETS, axes: 6 }
};
function toEquivalences(mask) {
  const byLetter = /* @__PURE__ */ new Map();
  for (let i = 0; i < mask.length; i++) {
    const ch = mask[i];
    if (ch === "-") continue;
    const group = byLetter.get(ch);
    if (group) group.push(i);
    else byLetter.set(ch, [i]);
  }
  const out = [];
  for (const group of byLetter.values()) if (group.length > 1) out.push(group);
  return out;
}
var EQUIVALENCES = Object.fromEntries(
  Object.keys(STEPS).map((s) => [s, toEquivalences(STEPS[s].mask)])
);
var FACE_NORMAL = [
  [0, 1, 0],
  // U
  [1, 0, 0],
  // R
  [0, 0, 1],
  // F
  [0, -1, 0],
  // D
  [-1, 0, 0],
  // L
  [0, 0, -1]
  // B
];
var FACE_U = [
  [1, 0, 0],
  // U: columns run left → right
  [0, 0, -1],
  // R: columns run front → back
  [1, 0, 0],
  // F
  [1, 0, 0],
  // D
  [0, 0, 1],
  // L: columns run back → front
  [-1, 0, 0]
  // B: columns run right → left
];
var FACE_V = [
  [0, 0, 1],
  // U: rows run back → front
  [0, -1, 0],
  // R: rows run top → bottom
  [0, -1, 0],
  // F
  [0, 0, -1],
  // D: rows run front → back
  [0, -1, 0],
  // L
  [0, -1, 0]
  // B
];
function faceletPosition(i) {
  const f = Math.floor(i / 9);
  const p = i % 9;
  const row2 = Math.floor(p / 3) - 1;
  const col2 = p % 3 - 1;
  const n = FACE_NORMAL[f];
  const u = FACE_U[f];
  const v = FACE_V[f];
  return {
    normal: n,
    pos: [
      n[0] + col2 * u[0] + row2 * v[0],
      n[1] + col2 * u[1] + row2 * v[1],
      n[2] + col2 * u[2] + row2 * v[2]
    ]
  };
}
var ROTATIONS2 = [
  ([x, y, z]) => [x, z, -y],
  // x
  ([x, y, z]) => [-z, y, x],
  // y  (F → L)
  ([x, y, z]) => [y, -x, z]
  // z  (U → R)
];
function keyOf(normal, pos) {
  return `${normal.join(",")}|${pos.join(",")}`;
}
var FACELET_BY_KEY = (() => {
  const m = /* @__PURE__ */ new Map();
  for (let i = 0; i < 54; i++) {
    const { normal, pos } = faceletPosition(i);
    m.set(keyOf(normal, pos), i);
  }
  return m;
})();
function permutationFor(rotate) {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const { normal, pos } = faceletPosition(i);
    const dest = FACELET_BY_KEY.get(keyOf(rotate(normal), rotate(pos)));
    if (dest === void 0) throw new Error(`rotation left facelet ${i} nowhere`);
    perm[dest] = i;
  }
  return perm;
}
function composePerm(a, b) {
  return a.map((i) => b[i]);
}
var IDENTITY_PERM = Array.from({ length: 54 }, (_, i) => i);
var ORIENTATIONS = (() => {
  const generators = ROTATIONS2.map(permutationFor);
  const seen = /* @__PURE__ */ new Map();
  const queue = [IDENTITY_PERM];
  seen.set(IDENTITY_PERM.join(","), IDENTITY_PERM);
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const g of generators) {
      const next = composePerm(cur, g);
      const key = next.join(",");
      if (seen.has(key)) continue;
      seen.set(key, next);
      queue.push(next);
    }
  }
  const all = [...seen.values()];
  if (all.length !== 24) throw new Error(`expected 24 orientations, got ${all.length}`);
  const byDownFace = /* @__PURE__ */ new Map();
  for (const perm of all) {
    const downFace = Math.floor(perm[31] / 9);
    const bucket = byDownFace.get(downFace);
    if (bucket) bucket.push(perm);
    else byDownFace.set(downFace, [perm]);
  }
  const firstSix = [...byDownFace.values()].map((b) => b[0]);
  const rest = [...byDownFace.values()].flatMap((b) => b.slice(1));
  if (firstSix.length !== 6) throw new Error(`expected 6 axes, got ${firstSix.length}`);
  return [...firstSix, ...rest];
})();
function stepSolvedInFrame(step, facelets) {
  return facelets.length === 54 && EQUIVALENCES[step].every((group) => group.every((index) => facelets[index] === facelets[group[0]]));
}

// third_party/cuberoot/core/packages/shared/src/cube-photo/lookup.ts
var PHOTO_ALG_SETS = ["pll", "oll", "cmll", "coll", "ell", "zbll", "ollcp", "1lll"];
var AUFS = ["", "U", "U2", "U'"];
var AUF_MOVES = AUFS.map((a) => parseScramble(a));
function cornerSimulation(corners) {
  const cp = [...corners.cp, 4, 5, 6, 7], ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const odd = cp.reduce((sum, v, i) => sum + cp.slice(i + 1).filter((w) => v > w).length, 0) % 2;
  if (odd) [ep[0], ep[1]] = [ep[1], ep[0]];
  return cubieToFacelet({ cp, co: [...corners.co, 0, 0, 0, 0], ep, eo: Array(12).fill(0) });
}
function photoRecognitionSets(recognition) {
  if (recognition.status === "ok") return photoAlgSets(recognition.candidates[0].facelet);
  if (recognition.status === "partial") {
    const eligible = recognition.candidates.map((c) => photoAlgSets(c.facelet));
    return eligible.length ? PHOTO_ALG_SETS.filter((set) => ["oll", "cmll", "coll", "ollcp"].includes(set) && eligible.every((sets) => sets.includes(set))) : [];
  }
  const corners = recognition.status === "corners-only" && recognition.cornerCandidates?.[0];
  return corners && photoAlgSets(cornerSimulation(corners)).includes("cmll") ? ["cmll"] : [];
}
function photoRecognitionInput(recognition) {
  if (recognition.status === "ok") return recognition.candidates[0].facelet;
  if (recognition.status === "partial") return { candidates: recognition.candidates };
  if (recognition.status === "corners-only") return recognition.cornerCandidates?.[0];
}
function photoAlgSets(facelet) {
  if (validateFacelet(facelet) !== null) return [];
  const state = fromFaceletString(facelet);
  if (!state || !isF2l(state) || isSolved(state)) return [];
  const sets = isOll(state) ? ["pll"] : [1, 3, 5, 7].every((i) => state.U[i] === state.U[4]) ? ["zbll", "oll", "coll"] : ["ollcp", "1lll", "oll"];
  const cornersSolved = stepSolvedInFrame("cll", facelet);
  if (cornersSolved && !sets.includes("pll")) sets.push("ell");
  else if (!cornersSolved) sets.push("cmll");
  return PHOTO_ALG_SETS.filter((set) => sets.includes(set));
}
function topCornersSolved(state) {
  return [0, 2, 6, 8].every((i) => state.U[i] === state.U[4]) && ["F", "R", "B", "L"].every((f) => state[f][0] === state[f][4] && state[f][2] === state[f][4]);
}
function photoAlgGoal(set, state) {
  if (set === "cmll") return stepSolvedInFrame("cmll", toFaceletString(state));
  if (!isF2l(state)) return false;
  if (set === "oll") return isOll(state);
  if (set === "ollcp" || set === "coll") return isOll(state) && topCornersSolved(state);
  return isSolved(state);
}
function photoAufOnly(facelet) {
  if (!photoAlgSets(facelet).includes("pll")) return null;
  const state = fromFaceletString(facelet);
  for (let i = 1; i < 4; i++) if (isSolved(applyMoves(state, 3, AUF_MOVES[i]))) {
    return { set: "pll", name: "AUF", caseName: "PLL skip", href: "/alg/3x3/pll", alg: AUFS[i], preAuf: "", postAuf: AUFS[i], turns: 1 };
  }
  return null;
}
function findPhotoAlg(state, set, file) {
  const first = matchingPhotoAlgs(state, set, file).next();
  return first.done ? null : first.value;
}
function findPhotoAlternatives(state, match, file) {
  return [...matchingPhotoAlgs(state, match.set, file, match)].filter((item) => item.alg !== match.alg);
}
function* matchingPhotoAlgs(input, set, file, selected) {
  if (typeof input !== "string" && "cp" in input && set !== "cmll") return;
  const facelets = typeof input === "string" ? [input] : "cp" in input ? [cornerSimulation(input)] : input.candidates.map((c) => c.facelet);
  if (!facelets.length || !facelets.every((facelet2) => photoAlgSets(facelet2).includes(set))) return;
  const facelet = facelets[0];
  if (set === "pll") {
    const alignment = photoAufOnly(facelet);
    if (alignment && facelets.every((f) => isSolved(applyMoves(fromFaceletString(f), 3, parseScramble(alignment.alg))))) {
      yield alignment;
      return;
    }
  }
  const state = fromFaceletString(facelet);
  const opened = AUF_MOVES.map((moves) => applyMoves(state, 3, moves));
  const remaining = facelets.slice(1).map((f) => fromFaceletString(f));
  const slugs = buildCaseSlugMap(file.cases, set);
  const seen = /* @__PURE__ */ new Set();
  for (const c of file.cases) {
    if (selected && (selected.caseId != null ? c.id !== selected.caseId : c.name !== selected.caseName)) continue;
    entries: for (const entry of c.algs.flat()) {
      let body;
      try {
        body = toMoveStringStrict(entry.alg);
      } catch {
        continue;
      }
      if (!body || body.split(/\s+/).some((token) => !parseScramble(token).length)) continue;
      const moves = parseScramble(body);
      for (let pre = 0; pre < 4; pre++) {
        const after = applyMoves(opened[pre], 3, moves);
        for (let post = 0; post < (set === "oll" ? 1 : 4); post++) {
          if (!photoAlgGoal(set, applyMoves(after, 3, AUF_MOVES[post]))) continue;
          const alg = mergeAdjacentMoves([AUFS[pre], body, AUFS[post]].filter(Boolean).join(" "));
          if (!remaining.every((candidate) => photoAlgGoal(set, applyMoves(candidate, 3, parseScramble(alg))))) continue;
          const slug = c.id == null ? [...slugs.bySlug].find(([, value]) => value === c)?.[0] : slugs.byId.get(c.id);
          if (!slug) continue;
          if (!seen.has(alg)) {
            seen.add(alg);
            yield {
              set,
              name: set === "ollcp" && !c.meta?.ollcp ? c.name : primaryCaseName("3x3", set, c),
              caseName: c.name,
              caseId: c.id,
              href: algCaseDetailHref("3x3", set, slug),
              alg,
              body,
              preAuf: AUFS[pre],
              postAuf: AUFS[post],
              turns: stm(alg),
              thumbnail: { alg: body, setup: c.setup, sticker: c.sticker }
            };
          }
          continue entries;
        }
      }
    }
  }
}

// third_party/cuberoot/core/packages/shared/src/cube-photo/analyze.ts
async function analyzeCubePhoto(input, load, emit = () => {
}) {
  const recognition = recognizePhoto(input.pixels, input.corners, input.corrections, input.front);
  emit({ type: "state", recognition });
  const target = photoRecognitionInput(recognition);
  const sets = photoRecognitionSets(recognition).filter((set) => !input.sets || input.sets.includes(set));
  const results = await Promise.all(sets.map(async (set) => {
    let result;
    try {
      const alignment = set === "pll" && typeof target === "string" && photoAufOnly(target);
      const file = alignment ? void 0 : await load(set);
      const match = alignment || findPhotoAlg(target, set, file);
      result = match ? { set, status: "found", match, alternatives: file ? findPhotoAlternatives(target, match, file) : [] } : { set, status: "missing" };
    } catch {
      result = { set, status: "error" };
    }
    emit({ type: "alg", result });
    return result;
  }));
  emit({ type: "done" });
  return { recognition, results: results.filter((r) => recognition.status !== "partial" || r.status !== "missing") };
}
function locateCubePhoto(pixels) {
  const detection = detectCubePhoto(pixels);
  return { detection, corners: detection.candidates[0]?.corners };
}

// third_party/cuberoot/core/packages/shared/src/skewb_notation.ts
function invertToken(tok) {
  const m = /^([A-Za-z]+)(\d*)('?)$/.exec(tok);
  if (!m) return tok;
  const [, ch, digits, prime] = m;
  const repeat = digits && digits !== "1" ? digits : "";
  return ch + repeat + (prime ? "" : "'");
}
function invert(alg) {
  if (!alg || !alg.trim()) return alg;
  const toks = alg.trim().split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = toks.length - 1; i >= 0; i--) out.push(invertToken(toks[i]));
  return out.join(" ");
}

// third_party/cuberoot/core/packages/shared/src/alg.ts
var OH_CMLL_TARGETS = {
  "Pi Backslash": "Pi Down Slash",
  "Pi Forward Slash": "Pi Up Slash",
  "U Forward Slash": "U Up Slash",
  "U Backslash": "U Down Slash",
  "U Front Row": "U Bottom Row",
  "U Back Row": "U Upper Row",
  "T Front Row": "T Bottom Row",
  "T Back Row": "T Top Row",
  "Sune Forward Slash": "Sune Up Slash",
  "Sune Backslash": "Sune Down Slash",
  "Antisune Right Bar": "Anti Sune Right Bar",
  "Antisune Columns": "Anti Sune Columns",
  "Antisune Backslash": "Anti Sune Down Slash",
  "Antisune X": "Anti Sune X",
  "Antisune Forward Slash": "Anti Sune Up Slash",
  "Antisune Left Bar": "Anti Sune Left Bar"
};
var algKey = (entry) => duplicateAlgKey(entry.alg);
var mergedOhCmllEntries = /* @__PURE__ */ new WeakSet();
function mergeOhCmll(base, oneHanded) {
  if (base.puzzle !== "3x3" || base.set !== "cmll") return base;
  if (oneHanded.puzzle !== "3x3" || oneHanded.set !== "oh-cmll") return base;
  const cases = base.cases.map((item) => ({ ...item, algs: item.algs.map((entries) => [...entries]) }));
  const byName = new Map(cases.map((item) => [item.name, item]));
  for (const sourceCase of oneHanded.cases) {
    const canonicalName = OH_CMLL_TARGETS[sourceCase.name] ?? sourceCase.name;
    const target = byName.get(canonicalName);
    if (!target) throw new Error(`OH CMLL source case has no canonical target: ${sourceCase.name}`);
    const targetAlgs = target.algs[0] ?? (target.algs[0] = []);
    const targetIndexByAlg = new Map(targetAlgs.map((entry, index) => [algKey(entry), index]));
    for (const entry of sourceCase.algs.flat()) {
      const key = algKey(entry);
      const existingIndex = targetIndexByAlg.get(key);
      if (existingIndex !== void 0) {
        const existing = targetAlgs[existingIndex];
        targetAlgs[existingIndex] = {
          ...existing,
          tags: [.../* @__PURE__ */ new Set([...existing.tags ?? [], "oh"])]
        };
        continue;
      }
      targetIndexByAlg.set(key, targetAlgs.length);
      const imported = {
        ...entry,
        setup: entry.setup ?? sourceCase.setup,
        tags: [.../* @__PURE__ */ new Set([...entry.tags ?? [], "oh"])]
      };
      mergedOhCmllEntries.add(imported);
      targetAlgs.push(imported);
    }
  }
  return { ...base, cases };
}
function canonicalize3x3AlgFile(file) {
  if (file.puzzle !== "3x3") return file;
  for (const c of file.cases) {
    c.setup = canonicalize3x3WideMoves(c.setup);
    if (c.standard !== void 0) c.standard = canonicalize3x3WideMoves(c.standard);
    for (const entry of c.algs.flat()) {
      entry.alg = canonicalize3x3WideMoves(entry.alg);
      if (entry.setup !== void 0) entry.setup = canonicalize3x3WideMoves(entry.setup);
      if (entry.algHtml !== void 0) entry.algHtml = canonicalize3x3WideMoves(entry.algHtml);
    }
    if (c.meta) {
      if (c.meta.scramble !== void 0) c.meta.scramble = canonicalize3x3WideMoves(c.meta.scramble);
      if (c.meta.optimal) {
        for (const solution of Object.values(c.meta.optimal)) {
          if (solution?.scramble !== void 0) {
            solution.scramble = canonicalize3x3WideMoves(solution.scramble);
          }
        }
      }
      if (c.meta.coep?.alg !== void 0) c.meta.coep.alg = canonicalize3x3WideMoves(c.meta.coep.alg);
      if (c.meta.coep?.scramble !== void 0) {
        c.meta.coep.scramble = canonicalize3x3WideMoves(c.meta.coep.scramble);
      }
    }
  }
  return file;
}
function nodeProcessEnv() {
  return process.env.NODE_ENV;
}
var algFileLoader = null;
async function fetchAlgFile(puzzle, set, opts) {
  let nodeEnv;
  try {
    nodeEnv = nodeProcessEnv();
  } catch {
  }
  const isDev = nodeEnv === "development";
  const base = isDev ? "/v1/alg/sets" : "https://api.cuberoot.me/v1/alg/sets";
  const query = new URLSearchParams();
  if (puzzle === "sq1" && set === "cs") query.set("v", "2026-08-15-squanmate");
  if (puzzle === "sq1" && set === "ep") query.set("v", "2026-08-31-ep-auf");
  if (puzzle === "fto" && (set === "pf" || set === "tl")) query.set("v", "2026-08-19-fto-stages");
  if (opts?.fresh) query.set("_", String(Date.now()));
  const queryString = query.toString();
  const url = `${base}/${encodeURIComponent(puzzle)}/${encodeURIComponent(set)}` + (queryString ? `?${queryString}` : "");
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Failed to load alg ${puzzle}/${set}: HTTP ${res.status}`);
  return await res.json();
}
async function loadAlg(puzzle, set, opts) {
  const oneHandedCmll = puzzle === "3x3" && set === "cmll" ? loadAlg("3x3", "oh-cmll", opts).catch(() => null) : null;
  let file = canonicalize3x3AlgFile(await (opts?.loader ?? algFileLoader ?? fetchAlgFile)(puzzle, set, opts));
  if (oneHandedCmll) {
    const source = await oneHandedCmll;
    if (source) file = mergeOhCmll(file, source);
  }
  if (file.puzzle === "skewb") {
    for (const c of file.cases) {
      const first = c.algs.flat()[0]?.alg ?? c.standard ?? "";
      if (first) c.setup = invert(first);
    }
  }
  return file;
}

// photo_runtime/entry.mjs
async function main() {
  const parts = [];
  let size = 0;
  for await (const part of process.stdin) {
    size += part.length;
    if (size > 16384) throw new Error("invalid_request");
    parts.push(part);
  }
  const request = JSON.parse(Buffer.concat(parts).toString("utf8"));
  const { width, height } = request;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 32 || height < 32 || width > 4096 || height > 4096 || width * height > 16e6) throw new Error("invalid_image");
  const raw = (0, import_node_fs.readFileSync)((0, import_node_path.resolve)(request.imagePath));
  if (raw.length !== width * height * 4) throw new Error("invalid_image");
  const pixels = resizePhotoPixels({ width, height, data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length) });
  const { corners } = locateCubePhoto(pixels);
  const result = {
    width: pixels.width,
    height: pixels.height,
    corners,
    status: "no-grid",
    results: [],
    applicableSets: [],
    assumptions: { f2lSolved: true, standardColorScheme: true }
  };
  if (!corners) return result;
  let libraries;
  const loaded = /* @__PURE__ */ new Map();
  const analysis = await analyzeCubePhoto({ pixels, corners, corrections: {} }, async (set) => {
    if (!libraries) libraries = JSON.parse((0, import_node_fs.readFileSync)((0, import_node_path.resolve)(request.catalogPath), "utf8"));
    if (!loaded.has(set)) loaded.set(set, loadAlg("3x3", set, { loader: async (_puzzle, slug) => {
      if (!libraries[slug]) throw new Error("catalog_unavailable");
      return libraries[slug];
    } }));
    return loaded.get(set);
  });
  result.status = analysis.recognition.status;
  if (result.status === "corners-only") result.assumptions.f2lSolved = "not-required";
  return { ...result, ...analysis, applicableSets: photoRecognitionSets(analysis.recognition) };
}
main().then((result) => process.stdout.write(JSON.stringify(result))).catch(() => {
  process.stdout.write(JSON.stringify({ error: "invalid_image" }));
  process.exitCode = 1;
});
