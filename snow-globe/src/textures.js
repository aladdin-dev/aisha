import * as THREE from 'three';

/** Быстрый детерминированный PRNG (mulberry32). */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function toTexture(canvas, { srgb = true, anisotropy = 4, wrap = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function grainTexture({ w = 512, h = 512, base, dark, light, seed = 1, lines = 80, wrap = true, contrast = 1 }) {
  const random = rng(seed);
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Мягкие широкие полосы тона.
  for (let i = 0; i < 8; i++) {
    const y = random() * h;
    const bh = h * (0.05 + random() * 0.16);
    const g = ctx.createLinearGradient(0, y - bh, 0, y + bh);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, i % 2 ? 'rgba(255,220,170,0.06)' : 'rgba(20,8,3,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Тонкие волокна вдоль оси U (по окружности подставки).
  for (let i = 0; i < lines; i++) {
    const baseY = random() * h;
    const amp = (0.6 + random() * 5) * contrast;
    const k1 = 1 + Math.floor(random() * 3);
    const k2 = 3 + Math.floor(random() * 5);
    const ph1 = random() * 6.28;
    const ph2 = random() * 6.28;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const u = (x / w) * Math.PI * 2;
      const y = baseY + amp * Math.sin(k1 * u + ph1) + amp * 0.35 * Math.sin(k2 * u + ph2);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineWidth = 0.5 + random() * 2.1;
    ctx.strokeStyle = i % 3 === 0 ? light : dark;
    ctx.globalAlpha = 0.05 + random() * 0.16;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Пара продолговатых сучков.
  for (let i = 0; i < 2; i++) {
    const cx = 90 + random() * (w - 180);
    const cy = 70 + random() * (h - 140);
    for (let r = 0; r < 5; r++) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 38 + r * 9, 6 + r * 2.5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = r < 2 ? dark : light;
      ctx.globalAlpha = 0.12 - r * 0.015;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // Едва заметная зернистость.
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (random() - 0.5) * 10;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
  }
  ctx.putImageData(image, 0, 0);
  return toTexture(canvas, { srgb: true, wrap });
}

export function makeWoodTextures(anisotropy) {
  const walnut = grainTexture({
    w: 1024,
    h: 512,
    base: '#5b311b',
    dark: '#1d0b05',
    light: '#d49a5f',
    seed: 41,
    lines: 160,
    contrast: 1.25,
  });
  const roof = grainTexture({
    w: 256,
    h: 256,
    base: '#4a2517',
    dark: '#150805',
    light: '#b0764f',
    seed: 73,
    lines: 55,
    contrast: 0.8,
  });
  const door = grainTexture({
    w: 256,
    h: 256,
    base: '#6c2d1b',
    dark: '#270c06',
    light: '#d49163',
    seed: 8,
    lines: 48,
    contrast: 0.75,
  });
  for (const t of [walnut, roof, door]) t.anisotropy = anisotropy;
  return { walnut, roof, door };
}

export function makeSnowBumpTexture(anisotropy) {
  const random = rng(102);
  const canvas = makeCanvas(256, 256);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 380; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const r = 2 + random() * 16;
    const v = 100 + Math.floor(random() * 75);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.28)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 2600; i++) {
    const v = 70 + Math.floor(random() * 120);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.16 + random() * 0.2})`;
    ctx.fillRect(random() * 256, random() * 256, 1 + random() * 1.5, 1 + random() * 1.5);
  }
  const tex = toTexture(canvas, { srgb: false, wrap: true });
  tex.repeat.set(4, 4);
  tex.anisotropy = anisotropy;
  return tex;
}

export function makeGlowTexture() {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.14, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.58, 'rgba(255,255,255,0.12)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return toTexture(canvas, { srgb: false });
}

const WINDOW_CURTAINS = [
  ['#a92f2b', '#4e1213', '#e9a34d'],
  ['#24533f', '#0e2b21', '#e8b764'],
  ['#7a2c47', '#331120', '#efb964'],
];

export function makeWindowTexture(variant = 0) {
  const canvas = makeCanvas(384, 384);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const palette = WINDOW_CURTAINS[variant % WINDOW_CURTAINS.length];

  const bg = ctx.createRadialGradient(170, 160, 10, 192, 192, 300);
  bg.addColorStop(0, '#fff1c4');
  bg.addColorStop(0.28, '#ffd071');
  bg.addColorStop(0.62, '#f39a38');
  bg.addColorStop(1, '#a84c1e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 384, 384);

  // Тёплые блики на стекле.
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = '#fff7dd';
  ctx.beginPath();
  ctx.ellipse(120, 105, 80, 150, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Шторы: мягкие складки, перехваченные лентой.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side === -1 ? 0 : 384, 0);
    ctx.scale(side === -1 ? 1 : -1, 1);
    const curtain = ctx.createLinearGradient(0, 0, 132, 0);
    curtain.addColorStop(0, palette[1]);
    curtain.addColorStop(0.5, palette[0]);
    curtain.addColorStop(1, palette[0]);
    ctx.fillStyle = curtain;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(126, 0);
    ctx.bezierCurveTo(122, 105, 72, 170, 52, 218);
    ctx.bezierCurveTo(78, 280, 110, 328, 128, 384);
    ctx.lineTo(0, 384);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      ctx.strokeStyle = i % 2 ? 'rgba(255,206,137,0.22)' : 'rgba(20,0,0,0.22)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(14 + i * 20, 0);
      ctx.bezierCurveTo(16 + i * 15, 110, 28 + i * 8, 170, 43, 216);
      ctx.stroke();
    }
    ctx.strokeStyle = palette[2];
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(40, 212);
    ctx.quadraticCurveTo(62, 228, 83, 211);
    ctx.stroke();
    ctx.restore();
  }

  // Маленькое украшение на окне — своё для каждого варианта.
  if (variant % 3 === 0) {
    // Свеча в подсвечнике.
    ctx.fillStyle = 'rgba(93,36,13,0.72)';
    ctx.fillRect(171, 250, 42, 95);
    ctx.fillStyle = 'rgba(255,245,203,0.95)';
    ctx.beginPath();
    ctx.ellipse(192, 226, 11, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,230,0.95)';
    ctx.beginPath();
    ctx.ellipse(192, 215, 5, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(74,28,12,0.72)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(155, 287);
    ctx.quadraticCurveTo(192, 275, 229, 287);
    ctx.stroke();
  } else if (variant % 3 === 1) {
    // Подвесной шарик.
    ctx.strokeStyle = 'rgba(80,32,12,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(192, 0);
    ctx.lineTo(192, 163);
    ctx.stroke();
    const b = ctx.createRadialGradient(182, 173, 2, 192, 190, 32);
    b.addColorStop(0, '#ffe7a0');
    b.addColorStop(0.45, palette[0]);
    b.addColorStop(1, palette[1]);
    ctx.fillStyle = b;
    ctx.beginPath();
    ctx.arc(192, 190, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,231,160,0.9)';
    ctx.fillRect(185, 158, 14, 10);
  } else {
    // Снежинка-подвеска.
    ctx.strokeStyle = 'rgba(255,243,200,0.85)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    const cx = 192;
    const cy = 188;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 31, cy + Math.sin(a) * 31);
      ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
      ctx.lineTo(cx + Math.cos(a + 0.7) * 27, cy + Math.sin(a + 0.7) * 27);
      ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
      ctx.lineTo(cx + Math.cos(a - 0.7) * 27, cy + Math.sin(a - 0.7) * 27);
      ctx.stroke();
    }
  }

  // Мягкое затемнение по краям, как от глубокой оконной рамы.
  const vig = ctx.createRadialGradient(192, 190, 100, 192, 192, 285);
  vig.addColorStop(0, 'rgba(52,17,5,0)');
  vig.addColorStop(1, 'rgba(48,14,4,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 384, 384);

  return toTexture(canvas, { srgb: true });
}

export function makeBrickTexture(anisotropy) {
  const random = rng(211);
  const canvas = makeCanvas(256, 512);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#bca58d';
  ctx.fillRect(0, 0, 256, 512);
  const cols = 4;
  const rows = 10;
  const bw = 256 / cols;
  const bh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? bw / 2 : 0;
    for (let c = -1; c < cols + 1; c++) {
      const x = c * bw + offset + 3;
      const y = r * bh + 3;
      const tone = 0.82 + random() * 0.28;
      const rr = Math.round(146 * tone);
      const gg = Math.round(72 * tone);
      const bb = Math.round(46 * tone);
      const g = ctx.createLinearGradient(x, y, x + bw - 6, y + bh - 6);
      g.addColorStop(0, `rgb(${rr + 22},${gg + 16},${bb + 10})`);
      g.addColorStop(1, `rgb(${rr},${gg},${bb})`);
      ctx.fillStyle = g;
      roundedRectPath(ctx, x, y, bw - 6, bh - 6, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(40,14,8,0.18)';
      ctx.fillRect(x + 3, y + bh - 9, bw - 12, 3);
      if (random() > 0.55) {
        ctx.fillStyle = 'rgba(255,209,158,0.12)';
        ctx.fillRect(x + 4, y + 4, bw * 0.55, 4);
      }
    }
  }
  const tex = toTexture(canvas, { srgb: true });
  tex.anisotropy = anisotropy;
  return tex;
}

export function makeStoneTexture(anisotropy) {
  const random = rng(133);
  const canvas = makeCanvas(512, 256);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#8d8578';
  ctx.fillRect(0, 0, 512, 256);
  const cols = 8;
  const rows = 2;
  const cw = 512 / cols;
  const ch = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? cw * 0.5 : 0;
    for (let c = -1; c < cols + 1; c++) {
      const x = c * cw + off + 4 + random() * 4;
      const y = r * ch + 5 + random() * 4;
      const w = cw - 9 - random() * 8;
      const h = ch - 11 - random() * 7;
      const t = 0.85 + random() * 0.28;
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, `rgb(${Math.round(188 * t)},${Math.round(181 * t)},${Math.round(167 * t)})`);
      g.addColorStop(1, `rgb(${Math.round(143 * t)},${Math.round(135 * t)},${Math.round(125 * t)})`);
      ctx.fillStyle = g;
      roundedRectPath(ctx, x, y, w, h, 14 + random() * 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,247,232,0.16)';
      roundedRectPath(ctx, x + 7, y + 6, w - 16, 7, 4);
      ctx.fill();
    }
  }
  const tex = toTexture(canvas, { srgb: true });
  tex.anisotropy = anisotropy;
  return tex;
}

export function makePlaqueTexture() {
  const canvas = makeCanvas(1024, 288);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const brass = ctx.createLinearGradient(0, 0, 0, 288);
  brass.addColorStop(0, '#b98a47');
  brass.addColorStop(0.16, '#f4d690');
  brass.addColorStop(0.48, '#c89a50');
  brass.addColorStop(0.78, '#a77737');
  brass.addColorStop(1, '#6e4b23');
  ctx.fillStyle = brass;
  ctx.fillRect(0, 0, 1024, 288);

  // Горизонтальная шлифовка латуни.
  const random = rng(55);
  for (let i = 0; i < 160; i++) {
    const y = random() * 288;
    ctx.strokeStyle = i % 2 ? `rgba(255,244,196,${0.03 + random() * 0.09})` : `rgba(47,24,7,${0.03 + random() * 0.08})`;
    ctx.lineWidth = 0.5 + random() * 1.6;
    ctx.beginPath();
    ctx.moveTo(random() * 60, y);
    ctx.lineTo(1024 - random() * 60, y + (random() - 0.5) * 2);
    ctx.stroke();
  }

  // Двойная рамка.
  ctx.strokeStyle = 'rgba(56,32,12,0.72)';
  ctx.lineWidth = 5;
  roundedRectPath(ctx, 17, 17, 990, 254, 22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,236,176,0.6)';
  ctx.lineWidth = 2;
  roundedRectPath(ctx, 29, 29, 966, 230, 15);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2a180c';
  ctx.shadowColor = 'rgba(255,236,175,0.48)';
  ctx.shadowOffsetY = 1.5;
  ctx.shadowBlur = 1;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '9px';
  ctx.font = '600 113px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('СНЕЖНЫЙ ШАР', 520, 120);

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '8px';
  ctx.font = '600 27px "Manrope", Arial, sans-serif';
  ctx.fillStyle = 'rgba(50,28,10,0.86)';
  ctx.fillText('ЗИМНЯЯ  СКАЗКА', 519, 213);

  // Маленькие снежинки-разделители.
  ctx.strokeStyle = 'rgba(55,31,11,0.78)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (const cx of [96, 928]) {
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * 17, 212 - Math.sin(a) * 17);
      ctx.lineTo(cx + Math.cos(a) * 17, 212 + Math.sin(a) * 17);
      ctx.stroke();
    }
  }
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  // Блик, скользящий по верхней кромке.
  const shine = ctx.createLinearGradient(0, 0, 1024, 120);
  shine.addColorStop(0, 'rgba(255,248,212,0)');
  shine.addColorStop(0.45, 'rgba(255,248,212,0.24)');
  shine.addColorStop(1, 'rgba(255,248,212,0)');
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, 1024, 80);

  return toTexture(canvas, { srgb: true, anisotropy: 8 });
}

export function makeAllTextures(anisotropy = 4) {
  const wood = makeWoodTextures(anisotropy);
  return {
    wood,
    snowBump: makeSnowBumpTexture(anisotropy),
    glow: makeGlowTexture(),
    windows: [0, 1, 2].map((v) => makeWindowTexture(v)),
    brick: makeBrickTexture(anisotropy),
    stone: makeStoneTexture(anisotropy),
    plaque: makePlaqueTexture(),
  };
}
