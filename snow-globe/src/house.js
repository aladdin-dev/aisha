import * as THREE from 'three';
import { GeoBatch, RoundedBoxGeometry, makeMatrix, addRod } from './geom.js';
import { GLOBE, HOUSE } from './config.js';

const W = HOUSE.width;
const D = HOUSE.depth;
const FH = HOUSE.floorH;
const WH = HOUSE.wallH;
const HALF_W = W / 2;
const HALF_D = D / 2;
const WALL_TOP = FH + WH;
const RA = HOUSE.roofAngle;
const SL = HOUSE.roofSlabLen;
const RD = HOUSE.roofDepth;

function triangularPrismShape(width, height) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  s.lineTo(width / 2, 0);
  s.lineTo(0, height);
  s.closePath();
  return s;
}

function archShape(width, rectHeight) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  s.lineTo(width / 2, 0);
  s.lineTo(width / 2, rectHeight);
  s.absarc(0, rectHeight, width / 2, 0, Math.PI, false);
  s.lineTo(-width / 2, 0);
  s.closePath();
  return s;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildHouse(mats) {
  const group = new THREE.Group();
  group.name = 'cozy-cottage';
  group.position.set(HOUSE.x, GLOBE.groundY, HOUSE.z);
  group.rotation.y = HOUSE.rotY;

  const batch = new GeoBatch();

  const addGeo = (geo, mat, local, anchor = null, color = null) => {
    const m = anchor ? anchor.clone().multiply(makeMatrix(local)) : makeMatrix(local);
    batch.add(geo, mat, m, color);
  };
  const addBox = (w, h, d, pos, mat, rot = [0, 0, 0], opts = {}, anchor = null) => {
    const geo = opts.bevel
      ? new RoundedBoxGeometry(w, h, d, opts.segments ?? 3, opts.bevel)
      : new THREE.BoxGeometry(w, h, d);
    addGeo(geo, mat, { pos, rot }, anchor, opts.color ?? null);
  };
  const addDirect = (geo, mat, local, anchor = null, opts = {}) => {
    const m = anchor ? anchor.clone().multiply(makeMatrix(local)) : makeMatrix(local);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.applyMatrix4(m);
    mesh.castShadow = Boolean(opts.cast);
    mesh.receiveShadow = Boolean(opts.receive);
    mesh.renderOrder = opts.renderOrder ?? 0;
    group.add(mesh);
    return mesh;
  };

  /* ----------------------------- фундамент и стены ----------------------------- */

  addBox(W + 0.11, FH + 0.035, D + 0.11, [0, (FH + 0.035) / 2, 0], mats.stone, [0, 0, 0], {
    bevel: 0.02,
    segments: 3,
  });
  addBox(W, WH, D, [0, FH + WH / 2, 0], mats.plaster, [0, 0, 0], { bevel: 0.014, segments: 2 });

  // Угловые стойки и обвязка фахверка.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(0.055, WH + 0.015, 0.055, [sx * (HALF_W - 0.022), FH + WH / 2, sz * (HALF_D - 0.012)], mats.woodFrame);
    }
  }
  addBox(W + 0.07, 0.058, 0.058, [0, WALL_TOP - 0.012, HALF_D + 0.012], mats.woodFrame);
  addBox(W + 0.07, 0.058, 0.058, [0, WALL_TOP - 0.012, -HALF_D - 0.012], mats.woodFrame);
  addBox(W + 0.065, 0.052, 0.06, [0, FH + 0.045, HALF_D + 0.014], mats.woodFrame);
  addBox(W + 0.065, 0.052, 0.06, [0, FH + 0.045, -HALF_D - 0.014], mats.woodFrame);
  addBox(0.058, 0.058, D + 0.06, [-HALF_W - 0.012, WALL_TOP - 0.012, 0], mats.woodFrame);
  addBox(0.058, 0.058, D + 0.06, [HALF_W + 0.012, WALL_TOP - 0.012, 0], mats.woodFrame);
  addBox(0.058, 0.052, D + 0.055, [-HALF_W - 0.012, FH + 0.045, 0], mats.woodFrame);
  addBox(0.058, 0.052, D + 0.055, [HALF_W + 0.012, FH + 0.045, 0], mats.woodFrame);
  // Подшивка карниза по бокам: закрывает просвет между верхом боковой стены
  // и нижней гранью ската (он был бы виден при взгляде сбоку).
  addBox(0.06, 0.145, D, [-HALF_W + 0.014, WALL_TOP + 0.032, 0], mats.woodFrame);
  addBox(0.06, 0.145, D, [HALF_W - 0.014, WALL_TOP + 0.032, 0], mats.woodFrame);

  // Маленькие косые подкосы по верхним углам — оживляют фасад.
  for (const sx of [-1, 1]) {
    addBox(0.04, 0.25, 0.04, [sx * 0.445, WALL_TOP - 0.14, HALF_D + 0.023], mats.woodFrame, [0, 0, -sx * 0.72]);
    addBox(0.04, 0.25, 0.04, [sx * 0.445, WALL_TOP - 0.14, -HALF_D - 0.023], mats.woodFrame, [0, 0, sx * 0.72]);
  }

  /* ---------------------------------- фронтоны ---------------------------------- */

  const gableH = HOUSE.ridgeY - WALL_TOP;
  const roofY = (HOUSE.ridgeY + HOUSE.eaveY) / 2;
  const roofMidX = HOUSE.eaveX / 2;
  // Нижняя грань ската крыши. Именно к ней теперь примыкает фронтон, поэтому
  // между торцевой стеной чердака и наклонными скатами не остаётся щелей.
  const roofUndersideY = (x) =>
    roofY - 0.026 / Math.cos(RA) - (Math.abs(x) - roofMidX) * Math.tan(RA) + 0.008;
  const gableBase = WALL_TOP - 0.005;
  const gableEdge = roofUndersideY(HALF_W);
  const gablePeak = roofUndersideY(0);
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-HALF_W, gableBase);
  gableShape.lineTo(HALF_W, gableBase);
  gableShape.lineTo(HALF_W, gableEdge);
  gableShape.lineTo(0, gablePeak);
  gableShape.lineTo(-HALF_W, gableEdge);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.055, bevelEnabled: false, steps: 1 });
  addGeo(gableGeo, mats.plaster, { pos: [0, 0, HALF_D - 0.055] });
  addGeo(gableGeo, mats.plasterWarm, { pos: [0, 0, -HALF_D] });

  // Верхняя обвязка фронтона.
  const gableAngle = Math.atan2(gableH - 0.055, HALF_W - 0.025);
  const gableBeamLen = Math.hypot(HALF_W - 0.025, gableH - 0.055);
  for (const sx of [-1, 1]) {
    addBox(0.043, gableBeamLen, 0.042, [sx * (HALF_W - 0.025) * 0.5, WALL_TOP + (gableH - 0.055) * 0.5, HALF_D + 0.012], mats.woodFrame, [
      0,
      0,
      sx * (Math.PI / 2 - gableAngle),
    ]);
    addBox(0.043, gableBeamLen, 0.042, [sx * (HALF_W - 0.025) * 0.5, WALL_TOP + (gableH - 0.055) * 0.5, -HALF_D - 0.012], mats.woodFrame, [
      0,
      0,
      sx * (Math.PI / 2 - gableAngle),
    ]);
  }
  addBox(W + 0.03, 0.05, 0.045, [0, WALL_TOP + 0.064, HALF_D + 0.018], mats.woodFrame);
  addBox(0.052, 0.105, 0.042, [0, WALL_TOP + 0.125, HALF_D + 0.022], mats.woodFrame);
  addBox(0.052, 0.19, 0.042, [0, HOUSE.ridgeY - 0.105, HALF_D + 0.022], mats.woodFrame);
  addBox(W + 0.03, 0.05, 0.045, [0, WALL_TOP + 0.064, -HALF_D - 0.018], mats.woodFrame);
  addBox(0.052, 0.105, 0.042, [0, WALL_TOP + 0.125, -HALF_D - 0.022], mats.woodFrame);
  addBox(0.052, 0.19, 0.042, [0, HOUSE.ridgeY - 0.105, -HALF_D - 0.022], mats.woodFrame);

  /* ----------------------------------- крыша ----------------------------------- */

  for (const sx of [-1, 1]) {
    const sign = sx;
    addBox(SL + 0.03, 0.052, RD, [sign * roofMidX, roofY, 0], mats.woodRoof, [0, 0, -sign * RA]);
  }

  for (const sx of [-1, 1]) {
    const nx = sx * Math.sin(RA);
    const ny = Math.cos(RA);
    const cx = sx * (roofMidX + nx * 0.068);
    const cy = roofY + ny * 0.068;
    addBox(SL + 0.035, 0.088, RD + 0.014, [cx, cy, 0], mats.snow, [0, 0, -sx * RA], {
      bevel: 0.038,
      segments: 4,
    });
    // Пухлый снежный валик на нижней кромке ската.
    addGeo(
      new THREE.CylinderGeometry(0.043, 0.043, RD + 0.025, 12, 1),
      mats.snow,
      { pos: [sx * (HOUSE.eaveX + 0.006), HOUSE.eaveY + 0.018, 0], rot: [Math.PI / 2, 0, 0] },
    );
  }

  // Коньковый снег.
  addGeo(new THREE.CylinderGeometry(0.083, 0.083, RD + 0.03, 16, 1), mats.snow, {
    pos: [0, HOUSE.ridgeY + 0.065, 0],
    rot: [Math.PI / 2, 0, 0],
  });
  // Снежные «подушки» на торцах конька.
  for (const sz of [-1, 1]) {
    addGeo(new THREE.SphereGeometry(1, 12, 8), mats.snow, {
      pos: [0, HOUSE.ridgeY + 0.065, sz * (RD / 2 - 0.005)],
      scale: [0.095, 0.085, 0.075],
    });
  }

  // Сосульки вдоль карнизов.
  const rand = seeded(77);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const len = 0.045 + rand() * 0.115;
      const r = 0.012 + rand() * 0.009;
      const z = -0.43 + (i + 0.25 + rand() * 0.5) * 0.086;
      addGeo(
        new THREE.ConeGeometry(r, len, 5),
        mats.ice,
        { pos: [sx * (HOUSE.eaveX + 0.018 + rand() * 0.008), HOUSE.eaveY + 0.008 - len / 2, z], rot: [0, 0, Math.PI] },
      );
    }
  }

  /* ---------------------------------- труба ---------------------------------- */

  addBox(0.19, 0.5, 0.19, [HOUSE.chimneyX, 1.195, HOUSE.chimneyZ], mats.brick);
  addBox(0.247, 0.044, 0.247, [HOUSE.chimneyX, 1.444, HOUSE.chimneyZ], mats.stoneDark, [0, 0, 0], {
    bevel: 0.016,
    segments: 2,
  });
  addBox(0.264, 0.064, 0.264, [HOUSE.chimneyX, 1.475, HOUSE.chimneyZ], mats.snow, [0, 0, 0], {
    bevel: 0.03,
    segments: 4,
  });
  addGeo(new THREE.SphereGeometry(1, 10, 7), mats.snow, {
    pos: [HOUSE.chimneyX + 0.082, 1.486, HOUSE.chimneyZ + 0.02],
    scale: [0.052, 0.04, 0.062],
  });
  addGeo(new THREE.SphereGeometry(1, 10, 7), mats.snow, {
    pos: [HOUSE.chimneyX - 0.07, 1.488, HOUSE.chimneyZ - 0.03],
    scale: [0.04, 0.034, 0.048],
  });
  // Снежный воротник у основания трубы.
  addBox(0.275, 0.05, 0.275, [HOUSE.chimneyX, 1.065, HOUSE.chimneyZ], mats.snow, [0, 0, 0], {
    bevel: 0.024,
    segments: 3,
  });

  /* ---------------------------------- окна ---------------------------------- */

  const addWindow = ({ anchor, width, height, variant, shutters = true, glow = true }) => {
    const w = width;
    const h = height;
    const frameMat = mats.woodTrim;
    const ft = 0.031;
    const fd = 0.052;

    // Светящееся полотно окна.
    addDirect(new THREE.PlaneGeometry(w - 0.006, h - 0.006), mats.windowMats[variant], { pos: [0, 0, 0.009] }, anchor, {
      renderOrder: 1,
    });
    if (glow) {
      const glowMesh = addDirect(new THREE.PlaneGeometry(w * 2.65, h * 2.75), mats.glowWarm, { pos: [0, -0.01, 0.058] }, anchor, {
        renderOrder: 2,
      });
      glowMesh.userData.glow = true;
    }
    // Рама.
    addBox(w + ft * 2, ft, fd, [0, h / 2 + ft / 2, 0.034], frameMat, [0, 0, 0], {}, anchor);
    addBox(w + ft * 2, ft, fd, [0, -h / 2 - ft / 2, 0.034], frameMat, [0, 0, 0], {}, anchor);
    addBox(ft, h, fd, [-w / 2 - ft / 2, 0, 0.034], frameMat, [0, 0, 0], {}, anchor);
    addBox(ft, h, fd, [w / 2 + ft / 2, 0, 0.034], frameMat, [0, 0, 0], {}, anchor);
    // Переплёт.
    addBox(0.017, h, 0.028, [0, 0, 0.04], mats.woodFrame, [0, 0, 0], {}, anchor);
    addBox(w, 0.017, 0.028, [0, 0.015, 0.04], mats.woodFrame, [0, 0, 0], {}, anchor);

    // Подоконник и снег на нём.
    addBox(w + 0.13, 0.036, 0.088, [0, -h / 2 - ft - 0.016, 0.054], mats.woodLight, [0, 0, 0], { bevel: 0.01, segments: 2 }, anchor);
    addBox(w + 0.115, 0.034, 0.09, [0, -h / 2 - ft + 0.012, 0.068], mats.snow, [0, 0, 0], { bevel: 0.015, segments: 3 }, anchor);
    // Снежная шапка на верхнем наличнике.
    addBox(w + 0.085, 0.036, 0.068, [0, h / 2 + ft + 0.016, 0.047], mats.snow, [0, 0, 0], { bevel: 0.016, segments: 3 }, anchor);

    if (shutters) {
      const sw = 0.066;
      const gap = 0.012;
      const sxPos = w / 2 + ft + gap + sw / 2;
      for (const sx of [-1, 1]) {
        addBox(sw, h + 0.035, 0.03, [sx * sxPos, 0, 0.02], mats.shutterGreen, [0, 0, 0], { bevel: 0.009, segments: 2 }, anchor);
        for (let j = 0; j < 4; j++) {
          addBox(sw - 0.022, 0.009, 0.011, [sx * sxPos, -h * 0.3 + j * (h * 0.2), 0.039], mats.shutterLight, [0, 0, 0], {}, anchor);
        }
        // Маленькая снежная нашлёпка сверху на ставне.
        addGeo(new THREE.SphereGeometry(1, 9, 5), mats.snow, {
          pos: [sx * sxPos, h / 2 + 0.024, 0.031],
          scale: [sw * 0.54, 0.021, 0.023],
        }, anchor);
      }
    }
  };

  // Большое окно слева от двери.
  addWindow({
    anchor: makeMatrix({ pos: [-0.225, 0.414, HALF_D + 0.004] }),
    width: 0.28,
    height: 0.3,
    variant: 0,
  });
  // Боковые окна — их видно, когда поворачиваешь шар.
  addWindow({
    anchor: makeMatrix({ pos: [-HALF_W - 0.004, 0.405, -0.035], rot: [0, -Math.PI / 2, 0] }),
    width: 0.25,
    height: 0.275,
    variant: 1,
  });
  addWindow({
    anchor: makeMatrix({ pos: [HALF_W + 0.004, 0.405, -0.035], rot: [0, Math.PI / 2, 0] }),
    width: 0.25,
    height: 0.275,
    variant: 2,
  });
  // Окно на задней стене — чтобы домик оставался живым при вращении на 360°.
  addWindow({
    anchor: makeMatrix({ pos: [0.06, 0.414, -HALF_D - 0.004], rot: [0, Math.PI, 0] }),
    width: 0.28,
    height: 0.3,
    variant: 2,
  });

  // Круглое чердачное окно.
  const addAtticWindow = (anchor, windowVariant = 0) => {
    addGeo(new THREE.TorusGeometry(0.103, 0.021, 8, 28), mats.woodTrim, { pos: [0, 0, 0.032] }, anchor);
    addGeo(new THREE.CylinderGeometry(0.092, 0.092, 0.016, 28), mats.woodFrame, { pos: [0, 0, 0.012], rot: [Math.PI / 2, 0, 0] }, anchor);
    addDirect(new THREE.CircleGeometry(0.086, 24), mats.windowMats[windowVariant], { pos: [0, 0, 0.024] }, anchor, { renderOrder: 1 });
    addDirect(new THREE.PlaneGeometry(0.48, 0.48), mats.glowWarm, { pos: [0, 0, 0.065] }, anchor, { renderOrder: 2 });
    addGeo(new THREE.BoxGeometry(0.016, 0.176, 0.022), mats.woodFrame, { pos: [0, 0, 0.034] }, anchor);
    addGeo(new THREE.BoxGeometry(0.176, 0.016, 0.022), mats.woodFrame, { pos: [0, 0, 0.034] }, anchor);
    addGeo(new THREE.SphereGeometry(1, 10, 6), mats.snow, { pos: [0.045, 0.112, 0.036], scale: [0.06, 0.022, 0.025] }, anchor);
    addGeo(new THREE.SphereGeometry(1, 10, 6), mats.snow, { pos: [-0.048, 0.11, 0.036], scale: [0.055, 0.02, 0.024] }, anchor);
  };
  addAtticWindow(makeMatrix({ pos: [0, 0.985, HALF_D + 0.022] }), 0);
  addAtticWindow(makeMatrix({ pos: [0, 0.985, -HALF_D - 0.022], rot: [0, Math.PI, 0] }), 1);

  /* ----------------------------------- дверь ----------------------------------- */

  const doorX = 0.25;
  const doorBase = 0.074;
  const doorW = 0.25;
  // Наличник-арка.
  const frameShape = archShape(doorW + 0.058, 0.38);
  const frameGeo = new THREE.ExtrudeGeometry(frameShape, { depth: 0.036, bevelEnabled: false, curveSegments: 12 });
  addGeo(frameGeo, mats.woodTrim, { pos: [doorX, doorBase, HALF_D - 0.004] });
  // Полотно двери.
  const doorShape = archShape(doorW, 0.38);
  const doorGeo = new THREE.ExtrudeGeometry(doorShape, { depth: 0.032, bevelEnabled: false, curveSegments: 12 });
  addGeo(doorGeo, mats.woodDoor, { pos: [doorX, doorBase + 0.004, HALF_D + 0.012] });
  // Досочки и филёнка.
  for (const lx of [-0.062, 0.004, 0.068]) {
    addBox(0.009, 0.345, 0.009, [doorX + lx, doorBase + 0.192, HALF_D + 0.047], mats.woodFrame);
  }
  addBox(doorW - 0.028, 0.02, 0.014, [doorX, doorBase + 0.025, HALF_D + 0.049], mats.woodFrame);
  addBox(doorW - 0.028, 0.016, 0.013, [doorX, doorBase + 0.38, HALF_D + 0.049], mats.woodFrame);
  // Маленькое окошко в двери.
  const doorWindowPos = [doorX, doorBase + 0.492, HALF_D + 0.052];
  addDirect(new THREE.CircleGeometry(0.041, 20), mats.windowMats[1], { pos: doorWindowPos }, null, { renderOrder: 1 });
  addGeo(new THREE.TorusGeometry(0.046, 0.0105, 6, 20), mats.woodFrame, { pos: doorWindowPos, rot: [0, 0, 0] });
  // Ручка.
  addGeo(new THREE.SphereGeometry(0.016, 12, 9), mats.brassBright, { pos: [doorX + 0.085, doorBase + 0.225, HALF_D + 0.06] });
  addGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6), mats.brass, {
    pos: [doorX + 0.085, doorBase + 0.225, HALF_D + 0.047],
    rot: [Math.PI / 2, 0, 0],
  });

  // Венок на двери.
  const wreath = { x: doorX, y: doorBase + 0.262, z: HALF_D + 0.063 };
  addGeo(new THREE.TorusGeometry(0.073, 0.024, 8, 24), mats.wreathGreen, { pos: [wreath.x, wreath.y, wreath.z] });
  const wr = seeded(9);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + wr() * 0.1;
    const rr = 0.073 + (wr() - 0.5) * 0.016;
    addGeo(new THREE.IcosahedronGeometry(1, 0), i % 2 ? mats.wreathLight : mats.wreathGreen, {
      pos: [wreath.x + Math.cos(a) * rr, wreath.y + Math.sin(a) * rr, wreath.z + 0.013],
      rot: [wr() * 3, wr() * 3, wr() * 3],
      scale: [0.021 + wr() * 0.012, 0.015 + wr() * 0.008, 0.021],
    });
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    addGeo(new THREE.SphereGeometry(0.0125, 8, 6), mats.berry, {
      pos: [wreath.x + Math.cos(a) * 0.075, wreath.y + Math.sin(a) * 0.075, wreath.z + 0.028],
    });
  }
  // Бант.
  const bowY = wreath.y - 0.083;
  for (const sx of [-1, 1]) {
    addGeo(new THREE.TorusGeometry(0.024, 0.0105, 6, 14), mats.ribbonRed, {
      pos: [wreath.x + sx * 0.024, bowY, wreath.z + 0.027],
      rot: [0, 0, sx * 0.5],
      scale: [1.35, 0.82, 1],
    });
    addBox(0.024, 0.074, 0.013, [wreath.x + sx * 0.024, bowY - 0.05, wreath.z + 0.026], mats.ribbonRed, [0, 0, sx * 0.28]);
  }
  addGeo(new THREE.SphereGeometry(0.017, 9, 7), mats.ribbonRed, { pos: [wreath.x, bowY, wreath.z + 0.042] });

  // Крылечко.
  addBox(0.39, 0.058, 0.2, [doorX, 0.031, HALF_D + 0.095], mats.stone, [0, 0, 0], { bevel: 0.022, segments: 3 });
  addBox(0.31, 0.034, 0.145, [doorX - 0.012, 0.066, HALF_D + 0.094], mats.snow, [0, 0, 0], { bevel: 0.016, segments: 3 });
  // Небольшой козырёк над дверью.
  addBox(0.35, 0.044, 0.12, [doorX, 0.602, HALF_D + 0.058], mats.woodFrame, [0.1, 0, 0]);
  addBox(0.345, 0.038, 0.105, [doorX, 0.638, HALF_D + 0.07], mats.snow, [0.1, 0, 0], { bevel: 0.017, segments: 3 });

  /* ---------------------------------- фонарь ---------------------------------- */

  const lx = 0.445;
  const ly = 0.535;
  const lz = 0.404;
  addRod(batch, mats.metalDark, [lx, ly + 0.09, HALF_D + 0.005], [lx, ly + 0.09, lz - 0.012], 0.008, 0.008, { radial: 6 });
  addRod(batch, mats.metalDark, [lx, ly + 0.09, lz - 0.01], [lx, ly + 0.075, lz], 0.008, 0.008, { radial: 6 });
  addBox(0.072, 0.016, 0.064, [lx, ly - 0.057, lz], mats.metalDark);
  addBox(0.062, 0.011, 0.054, [lx, ly + 0.05, lz], mats.metalDark);
  addBox(0.012, 0.095, 0.012, [lx - 0.03, ly, lz + 0.023], mats.metalDark);
  addBox(0.012, 0.095, 0.012, [lx + 0.03, ly, lz + 0.023], mats.metalDark);
  addBox(0.01, 0.095, 0.04, [lx - 0.03, ly, lz], mats.metalDark);
  addBox(0.01, 0.095, 0.04, [lx + 0.03, ly, lz], mats.metalDark);
  addBox(0.046, 0.081, 0.045, [lx, ly, lz], mats.lanternCore);
  // Крестовина на стекле фонаря.
  addBox(0.008, 0.082, 0.008, [lx, ly, lz + 0.026], mats.metalDark);
  addBox(0.047, 0.008, 0.008, [lx, ly, lz + 0.026], mats.metalDark);
  addGeo(new THREE.ConeGeometry(0.055, 0.045, 4), mats.metalDark, { pos: [lx, ly + 0.081, lz], rot: [0, Math.PI / 4, 0] });
  addGeo(new THREE.SphereGeometry(1, 10, 6), mats.snow, { pos: [lx, ly + 0.102, lz], scale: [0.047, 0.022, 0.044] });
  addGeo(new THREE.SphereGeometry(0.014, 9, 6), mats.ice, { pos: [lx - 0.026, ly - 0.034, lz + 0.03], scale: [0.7, 1.5, 0.7] });
  addDirect(new THREE.PlaneGeometry(0.34, 0.34), mats.glowLantern, { pos: [lx, ly, lz + 0.045] }, null, { renderOrder: 2 });

  /* -------------------------- снег на основных деталях -------------------------- */

  // Пушистые шапки на углах крыши и выступах.
  const snowDabs = [
    [-HOUSE.eaveX - 0.013, HOUSE.eaveY + 0.037, 0.44, 0.085, 0.047, 0.085],
    [HOUSE.eaveX + 0.013, HOUSE.eaveY + 0.037, 0.44, 0.085, 0.047, 0.085],
    [-HOUSE.eaveX - 0.013, HOUSE.eaveY + 0.037, -0.44, 0.085, 0.047, 0.085],
    [HOUSE.eaveX + 0.013, HOUSE.eaveY + 0.037, -0.44, 0.085, 0.047, 0.085],
    [-0.48, 0.706, 0.384, 0.085, 0.027, 0.04],
    [0.48, 0.706, 0.384, 0.085, 0.027, 0.04],
  ];
  for (const [x, y, z, sx, sy, sz] of snowDabs) {
    addGeo(new THREE.SphereGeometry(1, 12, 7), mats.snow, { pos: [x, y, z], scale: [sx, sy, sz] });
  }

  batch.build(group);

  // Карта тёплого света от окон для внутренней подсветки.
  group.updateMatrixWorld(true);
  const toWorld = (p) => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(group.matrixWorld);
  const smokeSource = toWorld([HOUSE.chimneyX, HOUSE.chimneyTop + 0.02, HOUSE.chimneyZ]);
  const windowLightPos = toWorld([-0.18, 0.42, HALF_D + 0.42]);
  const lanternLightPos = toWorld([0.42, 0.53, HALF_D + 0.3]);
  const backLightPos = toWorld([0.06, 0.42, -HALF_D - 0.42]);

  return {
    group,
    smokeSource,
    windowLightPos,
    lanternLightPos,
    backLightPos,
    seal: {
      gableEdge,
      gablePeak,
      roofUnderCenter: roofY - 0.026 / Math.cos(RA) + roofMidX * Math.tan(RA),
      roofUnderAtWall: roofY - 0.026 / Math.cos(RA) - (HALF_W - roofMidX) * Math.tan(RA),
      fasciaTop: WALL_TOP + 0.032 + 0.145 / 2,
    },
  };
}
