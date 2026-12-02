// Geometry shared by the verifier and the viewer. Coordinates are in micrometres.
export const ID = /^b(?:00[1-9]|0[1-9][0-9]|1[0-2][0-9]|13[0-5])$/;
export const UNIT = 100;
export const PITCH = 42000;
export const PLATFORM = 4750;
const OUTER_RADIUS = 3750;
const FOOT_PROFILE = [
  [0, 35400, 700],
  [800, 37000, 1500],
  [2600, 37000, 1500],
  [PLATFORM, 41300, 3650],
];
const QUARTER = [[5, 0], [4, 3], [3, 4], [0, 5]];

export const bodySize = ([cols, rows]) => [PITCH * cols - 500, PITCH * rows - 500];
export const topHeight = height => 7000 * height;
export const cross = ([ax, ay], [bx, by], [px, py]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
export const edges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);

export function roundedRectangle(x, y, width, length, radius) {
  if (radius === 0) return [[x, y], [x + width, y], [x + width, y + length], [x, y + length]];
  const minX = x + radius, maxX = x + width - radius;
  const minY = y + radius, maxY = y + length - radius;
  const r = radius / 5;
  const ring = [];
  const add = (a, b) => {
    const last = ring.at(-1);
    if (!last || last[0] !== a || last[1] !== b) ring.push([a, b]);
  };
  for (const [a,b] of QUARTER) add(maxX + a*r, maxY + b*r);
  for (const [a,b] of QUARTER) add(minX - b*r, maxY + a*r);
  for (const [a,b] of QUARTER) add(minX - a*r, minY - b*r);
  for (const [a,b] of QUARTER) add(maxX + b*r, minY - a*r);
  if (ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
  return ring;
}

export const bodyOutline = grid => roundedRectangle(0, 0, ...bodySize(grid), OUTER_RADIUS);
export const pocketOutline = ({ x, y, width, length, radius }) =>
  roundedRectangle(x * UNIT, y * UNIT, width * UNIT, length * UNIT, radius * UNIT);

export function footRings(col, row) {
  return FOOT_PROFILE.map(([z, width, radius]) => {
    const offset = (41500 - width) / 2;
    return { z, ring: roundedRectangle(col * PITCH + offset, row * PITCH + offset, width, width, radius) };
  });
}

export function area2(ring) {
  return edges(ring).reduce((sum, [[ax,ay],[bx,by]]) => sum + ax*by - ay*bx, 0);
}

const prismVolume6 = (ring, depth) => BigInt(area2(ring)) * BigInt(depth) * 3n;
let footVolume6 = 0n;
const sections = footRings(0, 0);
for (let i = 1; i < sections.length; i++) {
  const lower = sections[i - 1], upper = sections[i];
  // Simpson's rule is exact here: every vertex is linear in z, hence area
  // is quadratic. Summing the ring coordinates gives twice the midpoint.
  const twiceMid = lower.ring.map(([x,y], j) => [x + upper.ring[j][0], y + upper.ring[j][1]]);
  footVolume6 += BigInt(area2(lower.ring) + area2(twiceMid) + area2(upper.ring)) * BigInt(upper.z - lower.z) / 2n;
}

export function measureBin({ grid, height, pockets }) {
  const [cols, rows] = grid;
  const bodyVolume6 = prismVolume6(bodyOutline(grid), topHeight(height) - PLATFORM) + BigInt(cols * rows) * footVolume6;
  const pocketVolume6 = pockets.reduce((sum, p) => sum + prismVolume6(pocketOutline(p), p.depth * UNIT), 0n);
  return { bodyVolume6, pocketVolume6, shareTenths: Number(1000n * pocketVolume6 / bodyVolume6) };
}
