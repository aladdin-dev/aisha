import * as THREE from 'three';
import { GeoBatch, makeStarGeometry } from './geom.js';
import { GLOBE, TREE } from './config.js';
import { rng } from './textures.js';

const TAU = Math.PI * 2;
const LIGHT_HEX = [0xffd25c, 0xff4a3d, 0x55e889, 0x4dcaff, 0xff6dcc, 0xff9e3e, 0xa77bff];
const ORNAMENT_HEX = [0xd93a31, 0x1c8a72, 0xb84b7e, 0x3c71b6, 0xe67c31, 0xe7dcc5, 0xc92e42];

function srgbVec(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Приближённый радиус кроны на высоте y (локальные координаты ёлки).
export function helixRadius(y) {
  return 0.035 + 0.45 * (1 - clamp01((y - 0.28) / 0.96));
}

function makeLightsMaterial(colors, phases, sizes) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(colors.positions, 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors.colors, 3));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    name: 'garland-lights',
    uniforms: {
      uTime: { value: 0 },
      uHeightPx: { value: 900 },
    },
    vertexShader: [
      'uniform float uTime;',
      'uniform float uHeightPx;',
      'attribute vec3 aColor;',
      'attribute float aPhase;',
      'attribute float aSize;',
      'varying vec3 vColor;',
      'varying float vBright;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  float wave = sin(uTime * 1.55 - position.y * 8.5 + aPhase * 0.32);',
      '  float twinkle = sin(uTime * 2.85 + aPhase);',
      '  float pulse = 0.70 + 0.18 * wave + 0.17 * twinkle;',
      '  pulse += 0.18 * smoothstep(0.87, 1.0, twinkle);',
      '  pulse = clamp(pulse, 0.32, 1.25);',
      '  vBright = pulse;',
      '  vColor = aColor;',
      '  gl_PointSize = aSize * (0.88 + 0.20 * pulse) * uHeightPx / max(0.1, -mv.z);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying vec3 vColor;',
      'varying float vBright;',
      'void main() {',
      '  vec2 p = gl_PointCoord * 2.0 - 1.0;',
      '  float r2 = dot(p, p);',
      '  if (r2 > 1.0) discard;',
      '  float r = sqrt(r2);',
      '  float halo = exp(-r2 * 4.4) * (1.0 - r2);',
      '  float core = smoothstep(0.3, 0.04, r);',
      '  float crossRay = pow(max(0.0, 1.0 - abs(p.x) * 9.0), 2.0) * pow(max(0.0, 1.0 - abs(p.y) * 2.1), 2.0);',
      '  crossRay += pow(max(0.0, 1.0 - abs(p.y) * 9.0), 2.0) * pow(max(0.0, 1.0 - abs(p.x) * 2.1), 2.0);',
      '  vec3 col = mix(vColor, vec3(1.0), 0.42 * core);',
      '  col *= halo * 1.3 + core * 1.95 + crossRay * 0.17;',
      '  col *= vBright;',
      '  float alpha = clamp(halo * 1.1 + core * 1.2 + crossRay * 0.14, 0.0, 1.0) * clamp(vBright, 0.0, 1.0);',
      '  gl_FragColor = vec4(col, alpha);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    toneMapped: false,
  });
  material.userData.noCast = true;
  material.userData.noReceive = true;
  return { geometry, material };
}

export function buildTree(mats) {
  const group = new THREE.Group();
  group.name = 'christmas-tree';
  group.position.set(TREE.x, GLOBE.groundY, TREE.z);

  const batch = new GeoBatch();
  const random = rng(1937);

  // Ствол.
  batch.add(new THREE.CylinderGeometry(0.065, 0.1, 0.38, 9), mats.bark, { pos: [0, 0.17, 0] });
  batch.add(new THREE.SphereGeometry(1, 10, 6), mats.snow, { pos: [0, 0.045, 0.02], scale: [0.18, 0.05, 0.17] });

  const dark = new THREE.Color('#12382b');
  const mid = new THREE.Color('#1f553e');
  const light = new THREE.Color('#397258');
  const tmpColor = new THREE.Color();

  // Ярусы колючих лап. Каждая лапа — вытянутый конус, направленный от ствола
  // наружу и немного вниз; вершины собраны в batch и рисуются одним вызовом.
  const tiers = 7;
  const snowGeo = new THREE.SphereGeometry(1, 7, 4);
  const boughs = [];
  for (let t = 0; t < tiers; t++) {
    const attachY = 0.32 + t * 0.153;
    const outer = 0.47 - t * 0.051;
    const mainCount = 11;
    for (let i = 0; i < mainCount; i++) {
      const angle = (i / mainCount) * TAU + t * 0.41 + (random() - 0.5) * 0.12;
      const drop = 0.33 + random() * 0.11;
      const reach = outer * (0.93 + random() * 0.14);
      const len = reach / Math.cos(drop);
      const radius = len * 0.245;
      const dir = new THREE.Vector3(Math.cos(angle) * Math.cos(drop), -Math.sin(drop), Math.sin(angle) * Math.cos(drop));
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const geo = new THREE.ConeGeometry(radius, len, 5, 1, false);
      geo.translate(0, len / 2, 0);
      tmpColor.copy(dark).lerp(mid, 0.3 + random() * 0.7).lerp(light, t * 0.035 + random() * 0.22);
      batch.add(geo, mats.foliage, { pos: [0, attachY, 0], quat: q.toArray() }, tmpColor.getHex());
      boughs.push({ angle, attachY, drop, len, reach });

      // Снежная шапка ближе к кончику лапы.
      const f = 0.64 + random() * 0.13;
      const r = reach * f;
      batch.add(snowGeo, mats.snow, {
        pos: [Math.cos(angle) * r, attachY - Math.sin(drop) * len * f + 0.034, Math.sin(angle) * r],
        rot: [0, -angle, 0],
        scale: [outer * (0.17 + random() * 0.045), 0.027 + random() * 0.008, outer * (0.115 + random() * 0.035)],
      });
      if (i % 3 === 0) {
        const f2 = 0.88;
        batch.add(snowGeo, mats.snow, {
          pos: [Math.cos(angle) * reach * f2, attachY - Math.sin(drop) * len * f2 + 0.02, Math.sin(angle) * reach * f2],
          rot: [0, -angle, 0],
          scale: [outer * 0.105, 0.021, outer * 0.08],
        });
      }
    }

    // Дополнительные короткие лапы между основными — крона выглядит гуще.
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * TAU + t * 0.41 + 0.28 + random() * 0.1;
      const drop = 0.46 + random() * 0.08;
      const reach = outer * (0.68 + random() * 0.1);
      const len = reach / Math.cos(drop);
      const dir = new THREE.Vector3(Math.cos(angle) * Math.cos(drop), -Math.sin(drop), Math.sin(angle) * Math.cos(drop));
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const geo = new THREE.ConeGeometry(len * 0.23, len, 5, 1, false);
      geo.translate(0, len / 2, 0);
      tmpColor.copy(dark).lerp(mid, 0.35 + random() * 0.55);
      batch.add(geo, mats.foliage, { pos: [0, attachY + 0.035, 0], quat: q.toArray() }, tmpColor.getHex());
      const f = 0.7;
      if (i % 2 === 0) {
        batch.add(snowGeo, mats.snow, {
          pos: [Math.cos(angle) * reach * f, attachY + 0.035 - Math.sin(drop) * len * f + 0.03, Math.sin(angle) * reach * f],
          rot: [0, -angle, 0],
          scale: [outer * 0.1, 0.02, outer * 0.075],
        });
      }
    }
  }

  // Верхушка кроны.
  batch.add(new THREE.ConeGeometry(0.11, 0.32, 7, 1, false), mats.foliage, { pos: [0, 1.272, 0] }, mid.getHex());
  batch.add(snowGeo, mats.snow, { pos: [0.025, 1.3, 0.035], scale: [0.058, 0.05, 0.048] });

  /* ------------------------------ мишура и огоньки ------------------------------ */

  const garlandPoints = [];
  const turns = 3.12;
  const helixStart = 0.3;
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const y = 0.31 + t * 0.915;
    const a = 0.75 + t * turns * TAU;
    const r = helixRadius(y) + 0.018;
    garlandPoints.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const garlandCurve = new THREE.CatmullRomCurve3(garlandPoints);
  const garlandGeo = new THREE.TubeGeometry(garlandCurve, 190, 0.012, 5, false);
  batch.add(garlandGeo, mats.garlandGold, {});

  const lightPositions = [];
  const lightColors = [];
  const lightPhases = [];
  const lightSizes = [];
  const bulbGeo = new THREE.IcosahedronGeometry(1, 1);
  const bulbPositions = [];
  const bulbColors = [];
  const lightCount = 92;
  for (let i = 0; i < lightCount; i++) {
    const t = (i + 0.4 + random() * 0.25) / lightCount;
    const y = 0.305 + t * 0.925;
    const a = 0.75 + t * turns * TAU + 0.27 + (random() - 0.5) * 0.1;
    const rr = helixRadius(y) + 0.056 + random() * 0.022;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    const yy = y + (random() - 0.5) * 0.018;
    const hex = LIGHT_HEX[(i * 3 + Math.floor(random() * 4)) % LIGHT_HEX.length];
    lightPositions.push(x, yy, z);
    lightColors.push(...srgbVec(hex));
    lightPhases.push(i * 1.91 + random() * 2.4);
    lightSizes.push(0.072 + random() * 0.022);
    bulbPositions.push([x, yy, z]);
    bulbColors.push(hex);
    // Крошечная цветная колбочка под светящимся ореолом.
    batch.add(bulbGeo, mats.bulb, { pos: [x, yy, z], scale: [0.014, 0.016, 0.014] }, new THREE.Color(hex).getHex());
  }

  const lights = makeLightsMaterial(
    { positions: lightPositions, colors: lightColors },
    lightPhases,
    lightSizes,
  );
  const lightPoints = new THREE.Points(lights.geometry, lights.material);
  lightPoints.frustumCulled = false;
  lightPoints.renderOrder = 4;
  group.add(lightPoints);

  /* --------------------------------- игрушки --------------------------------- */

  const ornamentGeo = new THREE.IcosahedronGeometry(1, 2);
  const capGeo = new THREE.CylinderGeometry(0.009, 0.01, 0.018, 6);
  const ornaments = [];
  for (let i = 0; i < 29; i++) {
    const y = 0.43 + random() * 0.83;
    const a = random() * TAU;
    const rr = helixRadius(y) + 0.024 + random() * 0.025;
    const s = 0.032 + random() * 0.028;
    const p = [Math.cos(a) * rr, y, Math.sin(a) * rr];
    ornaments.push(p);
    const gold = random() < 0.26;
    if (gold) {
      batch.add(ornamentGeo, mats.ornamentGold, { pos: p, scale: [s, s * 1.08, s] });
      batch.add(capGeo, mats.garlandGold, { pos: [p[0], p[1] + s * 1.1 + 0.005, p[2]] });
    } else {
      const hex = ORNAMENT_HEX[Math.floor(random() * ORNAMENT_HEX.length)];
      batch.add(ornamentGeo, mats.ornament, { pos: p, scale: [s, s * 1.08, s] }, new THREE.Color(hex).getHex());
      batch.add(capGeo, mats.garlandGold, { pos: [p[0], p[1] + s * 1.1 + 0.005, p[2]] });
    }
    if (random() < 0.38) {
      batch.add(snowGeo, mats.snow, {
        pos: [p[0] - s * 0.15, p[1] + s * 0.82, p[2] + s * 0.2],
        scale: [s * 0.66, s * 0.26, s * 0.62],
      });
    }
  }

  batch.build(group);

  /* ---------------------------------- звезда ---------------------------------- */

  // Верхушка кроны заканчивается под звездой (1,432), чтобы над ней не
  // торчал кончик; сама звезда стоит центром в 1,485 и одним лучом вверх.
  const starY = 1.485;
  const starGeo = makeStarGeometry(0.118, 0.052, 0.03, 0.006);
  const starA = new THREE.Mesh(starGeo, mats.star);
  starA.position.set(0, starY, 0);
  starA.castShadow = false;
  const starB = new THREE.Mesh(starGeo, mats.star);
  starB.position.set(0, starY, 0);
  starB.rotation.y = Math.PI / 2;
  starB.castShadow = false;
  group.add(starA, starB);

  const starGlowMat = new THREE.SpriteMaterial({
    map: mats.glowGold.map,
    color: 0xffc15a,
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const starGlow = new THREE.Sprite(starGlowMat);
  starGlow.position.set(0, starY, 0.02);
  starGlow.scale.set(0.72, 0.72, 1);
  starGlow.renderOrder = 3;
  group.add(starGlow);

  return {
    group,
    lightMaterial: lights.material,
    lightCount,
    starGlow,
    starGlowMat,
    starMeshes: [starA, starB],
    ornaments,
  };
}
