import { GLOBE, HOUSE, TREE, SNOWMAN } from './config.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const cosH = Math.cos(HOUSE.rotY);
const sinH = Math.sin(HOUSE.rotY);

/** Высота только снежного покрова. На кромке стекла строго равна groundY. */
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const rim = clamp(r / GLOBE.rimRadius, 0, 1);
  const fade = 1 - smooth(0.84, 1.0, rim);
  const wave =
    0.014 * Math.sin(x * 7.3 + 1.2) * Math.cos(z * 6.1 - 0.4) +
    0.007 * Math.sin(x * 15 + z * 9 + 2.1) +
    0.005 * Math.sin((x - z) * 11.5);
  let y = GLOBE.groundY + wave * fade;
  y +=
    fade *
    (0.046 * Math.exp(-(((x - HOUSE.x) ** 2) / 0.34 + ((z - HOUSE.z) ** 2) / 0.24)) +
      0.045 * Math.exp(-(((x - TREE.x) ** 2 + (z - TREE.z) ** 2) / 0.1)) +
      0.035 * Math.exp(-(((x - SNOWMAN.x) ** 2 + (z - SNOWMAN.z) ** 2) / 0.06)) +
      0.02 * Math.exp(-(((x + 0.08) ** 2) / 0.38 + ((z - 0.42) ** 2) / 0.22)));
  return y;
}

const SNOWBALLS = [
  [0.17, 0.195],
  [0.405, 0.143],
  [0.62, 0.106],
];

/**
 * Верхняя поверхность, на которой может задержаться снежинка: снег, крыша,
 * ёлка и снеговик. Используется лёгкой физикой частиц.
 */
export function surfaceHeight(x, z) {
  let h = terrainHeight(x, z);

  // Домик: локальные координаты с учётом поворота.
  const dx = x - HOUSE.x;
  const dz = z - HOUSE.z;
  const lx = cosH * dx - sinH * dz;
  const lz = sinH * dx + cosH * dz;
  const halfRoofDepth = HOUSE.roofDepth * 0.5;
  if (Math.abs(lx) <= HOUSE.eaveX + 0.025 && Math.abs(lz) <= halfRoofDepth) {
    const slopeY = HOUSE.ridgeY - Math.abs(lx) * ((HOUSE.ridgeY - HOUSE.eaveY) / HOUSE.eaveX);
    h = Math.max(h, GLOBE.groundY + slopeY + 0.11);
  }
  if (Math.abs(lx - HOUSE.chimneyX) <= 0.13 && Math.abs(lz - HOUSE.chimneyZ) <= 0.13) {
    h = Math.max(h, GLOBE.groundY + HOUSE.chimneyTop + 0.03);
  }

  // Ёлка — упрощённый конус.
  const tx = x - TREE.x;
  const tz = z - TREE.z;
  const tr = Math.hypot(tx, tz);
  if (tr < TREE.radius + 0.04) {
    h = Math.max(h, GLOBE.groundY + TREE.height - Math.max(0, tr - 0.04) * 2.56);
  }

  // Снеговик — три шара.
  const sx = x - SNOWMAN.x;
  const sz = z - SNOWMAN.z;
  const sd2 = sx * sx + sz * sz;
  for (let i = 0; i < SNOWBALLS.length; i++) {
    const [cy, r] = SNOWBALLS[i];
    if (sd2 < r * r * 0.92) {
      h = Math.max(h, GLOBE.groundY + cy + Math.sqrt(Math.max(0, r * r - sd2)) - 0.006);
    }
  }
  if (sd2 < 0.092 * 0.092) {
    h = Math.max(h, GLOBE.groundY + 0.862);
  }
  return h;
}
