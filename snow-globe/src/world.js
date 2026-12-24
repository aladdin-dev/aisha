import * as THREE from 'three';
import { GLOBE, HOUSE, TREE, PINES } from './config.js';
import { GeoBatch, RoundedBoxGeometry, makeMatrix, addRod } from './geom.js';
import { makeAllTextures, rng } from './textures.js';
import { createMaterials } from './materials.js';
import { buildHouse } from './house.js';
import { buildTree } from './tree.js';
import { buildSnowman } from './snowman.js';
import { terrainHeight } from './terrain.js';

const TAU = Math.PI * 2;

/* -------------------------------------------------------------------------- */
/*                                    Стекло                                  */
/* -------------------------------------------------------------------------- */

const glassVertex = `
  varying vec3 vWN;
  varying vec3 vVN;
  varying vec3 vWP;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWP = wp.xyz;
    vWN = normalize(mat3(modelMatrix) * normal);
    vVN = normalize(mat3(viewMatrix) * vWN);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const glassFrontFragment = `
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vWN;
  varying vec3 vVN;
  varying vec3 vWP;

  float softEllipse(vec2 p, vec2 center, vec2 halfSize, float angle) {
    float cs = cos(angle);
    float sn = sin(angle);
    vec2 d = p - center;
    vec2 q = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
    return (q.x * q.x) / (halfSize.x * halfSize.x) + (q.y * q.y) / (halfSize.y * halfSize.y);
  }

  void main() {
    vec3 N = normalize(vWN);
    vec3 V = normalize(cameraPosition - vWP);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 3.05);
    vec3 R = reflect(-V, N);
    vec2 uv = vVN.xy;
    vec3 col = vec3(0.0);
    float alpha = 0.0;

    // Едва заметная холодная дымка в центре.
    col += vec3(0.025, 0.055, 0.1);
    alpha += 0.006;

    // Толщина стекла на краях: френелевский ободок.
    vec3 rimCol = mix(vec3(0.25, 0.48, 0.84), vec3(0.71, 0.88, 1.0), smoothstep(-0.62, 0.55, N.y));
    col += rimCol * fres * 1.22;
    alpha += fres * 0.53;

    // Отражение холодного неба, подчёркивающее округлость.
    vec3 env = mix(vec3(0.08, 0.18, 0.33), vec3(0.42, 0.63, 0.92), smoothstep(-0.3, 0.8, R.y));
    col += env * fres * 0.24;

    // Отражения окна-софтбокса. Рисуем их в пространстве нормалей камеры:
    // так блики остаются стабильными на сферической поверхности при зуме.
    float e1 = softEllipse(uv, vec2(-0.59, 0.43), vec2(0.072, 0.34), -0.26);
    float m1 = 1.0 - smoothstep(0.42, 1.0, e1);
    float c1 = 1.0 - smoothstep(0.12, 0.72, e1);
    col += vec3(0.88, 0.955, 1.0) * (m1 * 0.53 + c1 * 0.42);
    alpha += m1 * 0.3 + c1 * 0.25;

    float e1b = softEllipse(uv, vec2(-0.512, 0.46), vec2(0.025, 0.27), -0.26);
    float m1b = 1.0 - smoothstep(0.3, 1.0, e1b);
    col += vec3(0.96, 0.985, 1.0) * m1b * 0.74;
    alpha += m1b * 0.36;

    // Тонкая холодная полоска у левого ребра.
    float e2 = softEllipse(uv, vec2(-0.795, 0.15), vec2(0.036, 0.265), 0.05);
    float m2 = 1.0 - smoothstep(0.25, 1.0, e2);
    col += vec3(0.5, 0.77, 1.0) * m2 * 0.56;
    alpha += m2 * 0.22;

    // Голубой блик справа и маленькое верхнее окно.
    float e3 = softEllipse(uv, vec2(0.58, 0.4), vec2(0.058, 0.275), 0.34);
    float m3 = 1.0 - smoothstep(0.25, 1.0, e3);
    col += vec3(0.42, 0.68, 1.0) * m3 * 0.55;
    alpha += m3 * 0.21;

    float e4 = softEllipse(uv, vec2(0.09, 0.78), vec2(0.19, 0.038), -0.14);
    float m4 = 1.0 - smoothstep(0.25, 1.0, e4);
    col += vec3(0.74, 0.89, 1.0) * m4 * 0.47;
    alpha += m4 * 0.19;

    // Тёплый отблеск гирлянды внизу справа.
    float e5 = softEllipse(uv, vec2(0.52, -0.56), vec2(0.12, 0.07), 0.45);
    float m5 = 1.0 - smoothstep(0.2, 1.0, e5);
    col += vec3(1.0, 0.58, 0.29) * m5 * 0.55;
    alpha += m5 * 0.19;

    // Мягкое сияние вдоль верхней кромки.
    float streak = smoothstep(0.52, 0.92, fres) * smoothstep(0.25, 0.78, dot(N, normalize(vec3(-0.45, 0.5, 0.74))));
    col += vec3(0.62, 0.82, 1.0) * streak * 0.13;
    alpha += streak * 0.045;

    float shimmer = 0.97 + 0.03 * sin(uTime * 0.52);
    gl_FragColor = vec4(col * shimmer, clamp(alpha, 0.0, 0.94) * uOpacity);
  }
`;

const glassBackFragment = `
  uniform float uOpacity;
  varying vec3 vWN;
  varying vec3 vWP;
  void main() {
    vec3 N = normalize(vWN);
    vec3 V = normalize(cameraPosition - vWP);
    float facing = abs(dot(N, V));
    float rim = pow(1.0 - facing, 2.75);
    vec3 col = mix(vec3(0.035, 0.1, 0.22), vec3(0.28, 0.54, 0.88), rim);
    float alpha = 0.018 + rim * 0.22;
    gl_FragColor = vec4(col, alpha * uOpacity);
  }
`;

function buildGlass() {
  const geo = new THREE.SphereGeometry(GLOBE.radius, 68, 52);
  const uniforms = { uTime: { value: 0 }, uOpacity: { value: 1 } };

  const backMat = new THREE.ShaderMaterial({
    name: 'glass-inner-rim',
    vertexShader: glassVertex,
    fragmentShader: glassBackFragment,
    uniforms,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const frontMat = new THREE.ShaderMaterial({
    name: 'glass-outer',
    vertexShader: glassVertex,
    fragmentShader: glassFrontFragment,
    uniforms,
    side: THREE.FrontSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const back = new THREE.Mesh(geo, backMat);
  back.name = 'glass-inner';
  back.renderOrder = 6;
  back.frustumCulled = false;

  const front = new THREE.Mesh(geo, frontMat);
  front.name = 'glass-outer';
  front.renderOrder = 8;
  front.frustumCulled = false;

  return { front, back, uniforms };
}

/* -------------------------------------------------------------------------- */
/*                              Деревянная подставка                           */
/* -------------------------------------------------------------------------- */

function curvedPanelGeometry(radius, halfAngle, height, cols = 22, rows = 3) {
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const y = -height / 2 + v * height;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const a = -halfAngle + u * halfAngle * 2;
      pos.push(radius * Math.sin(a), y, radius * Math.cos(a) - radius);
      norm.push(Math.sin(a), 0, Math.cos(a));
      uv.push(u, v);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + cols + 1;
      const c = a + 1;
      const d = b + 1;
      idx.push(a, c, b, c, d, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function buildBase(mats, tx) {
  const group = new THREE.Group();
  group.name = 'turned-walnut-base';

  // Нижняя точка → внешний профиль → верхняя площадка. Профиль подобран как
  // у настоящей точёной подставки: устойчивый футер, широкая талия, шейка.
  const outerControl = [
    [1.535, -1.646],
    [1.605, -1.632],
    [1.651, -1.588],
    [1.667, -1.52],
    [1.657, -1.43],
    [1.62, -1.3],
    [1.555, -1.18],
    [1.475, -1.075],
    [1.405, -0.997],
    [1.37, -0.955],
    [1.366, -0.932],
    [1.392, -0.91],
    [1.437, -0.895],
    [1.455, -0.87],
    [1.453, -0.838],
    [1.434, -0.815],
    [1.395, -0.802],
  ].map(([r, y]) => new THREE.Vector3(r, y, 0));
  const curve = new THREE.CatmullRomCurve3(outerControl, false, 'centripetal', 0.5);
  const sampled = curve.getPoints(58);
  const profile = [
    new THREE.Vector2(0, -1.648),
    new THREE.Vector2(1.15, -1.648),
    new THREE.Vector2(1.36, -1.65),
    ...sampled.map((p) => new THREE.Vector2(p.x, p.y)),
    new THREE.Vector2(1.34, -0.799),
    new THREE.Vector2(0.9, -0.799),
    new THREE.Vector2(0, -0.799),
  ];
  const lathe = new THREE.LatheGeometry(profile, 104);
  const body = new THREE.Mesh(lathe, mats.woodBase);
  body.name = 'walnut-lathe';
  body.castShadow = false;
  body.receiveShadow = true;
  group.add(body);

  const batch = new GeoBatch();
  const flat = [Math.PI / 2, 0, 0];
  // Точёные деревянные валики и латунные обручи.
  batch.add(new THREE.TorusGeometry(1.396, 0.021, 10, 104), mats.woodRoof, { pos: [0, -0.804, 0], rot: flat });
  batch.add(new THREE.TorusGeometry(1.345, 0.0085, 8, 104), mats.brassBright, { pos: [0, -0.793, 0], rot: flat });
  batch.add(new THREE.TorusGeometry(1.449, 0.010, 8, 104), mats.brass, { pos: [0, -0.874, 0], rot: flat });
  batch.add(new THREE.TorusGeometry(1.369, 0.0115, 8, 104), mats.brass, { pos: [0, -0.955, 0], rot: flat });
  batch.add(new THREE.TorusGeometry(1.635, 0.0105, 8, 104), mats.brass, { pos: [0, -1.595, 0], rot: flat });
  batch.add(new THREE.TorusGeometry(1.555, 0.009, 8, 104), mats.brass, { pos: [0, -1.639, 0], rot: flat });
  // Два тонких точёных пояска на корпусе.
  batch.add(new THREE.TorusGeometry(1.513, 0.008, 8, 104), mats.woodRoof, { pos: [0, -1.12, 0], rot: flat });
  batch.add(new THREE.TorusGeometry(1.61, 0.0085, 8, 104), mats.woodRoof, { pos: [0, -1.37, 0], rot: flat });

  // Латунные заклёпки по верхнему ободу.
  const stud = new THREE.SphereGeometry(1, 10, 7);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU + 0.08;
    batch.add(stud, mats.brassBright, {
      pos: [Math.sin(a) * 1.448, -0.852, Math.cos(a) * 1.448],
      scale: [0.015, 0.013, 0.015],
    });
  }
  batch.build(group);

  // Изогнутая латунная табличка повторяет округлость подставки.
  const plaqueGroup = new THREE.Group();
  plaqueGroup.name = 'brass-plaque';
  plaqueGroup.position.set(0, -1.276, 1.62);
  plaqueGroup.rotation.x = -0.45;

  const backing = new THREE.Mesh(curvedPanelGeometry(1.602, 0.218, 0.214), mats.brass);
  backing.position.z = -0.004;
  backing.castShadow = false;
  plaqueGroup.add(backing);

  const plaqueMat = new THREE.MeshStandardMaterial({
    name: 'plaque',
    map: tx.plaque,
    color: 0xfff2d6,
    roughness: 0.4,
    metalness: 0.28,
    emissive: 0xffffff,
    emissiveMap: tx.plaque,
    emissiveIntensity: 0.32,
  });
  const plate = new THREE.Mesh(curvedPanelGeometry(1.602, 0.19, 0.17), plaqueMat);
  plate.position.z = 0.006;
  plaqueGroup.add(plate);

  const rivets = new GeoBatch();
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const x = sx * 0.287;
      const z = Math.sqrt(Math.max(0, 1.602 * 1.602 - x * x)) - 1.602 + 0.011;
      rivets.add(stud, mats.brassBright, { pos: [x, sy * 0.0865, z], scale: [0.011, 0.011, 0.006] });
    }
  }
  rivets.build(plaqueGroup, { cast: false, receive: true });
  group.add(plaqueGroup);

  return group;
}

/* -------------------------------------------------------------------------- */
/*                       Снежный покров и деревня внутри шара                 */
/* -------------------------------------------------------------------------- */

function buildTerrain(mats) {
  const rings = 32;
  const seg = 100;
  const R = GLOBE.rimRadius;
  const pos = [];
  const col = [];
  const uv = [];
  const idx = [];
  const base = new THREE.Color('#f3f8ff');
  const cool = new THREE.Color('#bcd8f3');
  const warm = new THREE.Color('#fff3dd');
  const tmp = new THREE.Color();
  for (let j = 0; j <= rings; j++) {
    const rr = (j / rings) * R;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const edge = j === rings;
      const y = edge ? GLOBE.groundY : terrainHeight(x, z);
      pos.push(x, y, z);
      uv.push(x / R * 0.5 + 0.5, z / R * 0.5 + 0.5);

      const rim = Math.min(1, Math.max(0, (rr / R - 0.82) / 0.18));
      const wave = 0.5 + 0.5 * Math.sin(x * 8.3 + 0.5) * Math.cos(z * 7.2 - 0.3);
      tmp.copy(base).lerp(cool, wave * 0.14 + rim * 0.32);
      // Тёплый отсвет возле домика.
      const nearHouse = Math.exp(-(((x - HOUSE.x + 0.08) ** 2) / 0.35 + ((z - HOUSE.z - 0.35) ** 2) / 0.22));
      tmp.lerp(warm, nearHouse * 0.28);
      if (edge) tmp.lerp(cool, 0.3);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i;
      const b = a + seg + 1;
      const c = a + 1;
      const d = b + 1;
      idx.push(a, c, b, c, d, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mats.snowMesh);
  mesh.name = 'snow-terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function buildSnowDriftsAndPath(mats) {
  const group = new THREE.Group();
  group.name = 'drifts-and-path';
  const batch = new GeoBatch();
  const snowGeo = new THREE.SphereGeometry(1, 12, 7);
  const random = rng(404);

  // Несколько мягких сугробов у построек и у кромки — без «камешков» на поляне.
  const drifts = [
    [-0.94, 0.13, 0.14, 0.042, 0.105, 0.2],
    [-0.68, -0.47, 0.16, 0.05, 0.11, -0.4],
    [-0.38, 0.49, 0.115, 0.035, 0.075, 0.1],
    [0.25, 0.78, 0.12, 0.032, 0.075, 0.25],
    [0.63, 0.72, 0.115, 0.034, 0.085, -0.15],
    [0.93, 0.53, 0.095, 0.034, 0.075, 0.3],
    [1.02, 0.16, 0.11, 0.042, 0.09, 0.05],
    [0.34, -0.58, 0.15, 0.042, 0.09, -0.2],
  ];
  for (const [x, z, sx, sy, sz, rot] of drifts) {
    batch.add(snowGeo, mats.snow, {
      pos: [x, terrainHeight(x, z) + sy * 0.16, z],
      rot: [0, rot, 0],
      scale: [sx, sy, sz],
    });
  }
  batch.build(group, { cast: false, receive: true });

  // Каменная дорожка от крыльца.
  const pathBatch = new GeoBatch();
  const stones = [
    [0.03, 0.455, 0.086, 0.062, -0.2],
    [0.02, 0.58, 0.076, 0.058, 0.18],
    [0.078, 0.692, 0.088, 0.062, -0.12],
    [0.18, 0.772, 0.081, 0.057, 0.22],
    [0.305, 0.84, 0.088, 0.062, 0.04],
    [0.42, 0.875, 0.068, 0.051, -0.22],
  ];
  const stoneGeo = new THREE.CylinderGeometry(1, 1.06, 0.024, 14, 1);
  for (const [x, z, sx, sz, rot] of stones) {
    const y = terrainHeight(x, z) + 0.004;
    pathBatch.add(stoneGeo, mats.pathStone, { pos: [x, y, z], rot: [0, rot, 0], scale: [sx, 1, sz] });
    // Снежные нашлёпки у краёв камня.
    for (let k = 0; k < 2; k++) {
      const aa = rot + random() * TAU;
      pathBatch.add(snowGeo, mats.snow, {
        pos: [x + Math.cos(aa) * sx * 0.86, terrainHeight(x, z) + 0.022, z + Math.sin(aa) * sz * 0.86],
        scale: [0.04 + random() * 0.025, 0.016, 0.03 + random() * 0.02],
      });
    }
  }
  pathBatch.build(group, { cast: false, receive: true });
  return group;
}

function buildPines(mats) {
  const group = new THREE.Group();
  group.name = 'background-pines';
  const batch = new GeoBatch();
  const random = rng(909);
  const snowGeo = new THREE.SphereGeometry(1, 10, 6);

  for (const pine of PINES) {
    const baseY = terrainHeight(pine.x, pine.z);
    const h = pine.h;
    const r = pine.r;
    batch.add(new THREE.CylinderGeometry(0.025 * h / 0.5, 0.04 * h / 0.5, h * 0.26, 7), mats.bark, {
      pos: [pine.x, baseY + h * 0.1, pine.z],
    });
    const tiers = [
      [0.13, 0.5, 1.0],
      [0.36, 0.39, 0.74],
      [0.58, 0.42, 0.48],
    ];
    for (let t = 0; t < tiers.length; t++) {
      const [by, th, tr] = tiers[t];
      const height = th * h;
      const radius = tr * r;
      const baseTier = baseY + by * h;
      const ny = baseTier + height / 2;
      const color = t === 0 ? '#153d30' : t === 1 ? '#1c4b39' : '#255743';
      batch.add(new THREE.ConeGeometry(radius, height, 8, 1), mats.shrub, { pos: [pine.x, ny, pine.z] }, new THREE.Color(color).getHex());
      // Снежная шапка покрывает верхнюю половину яруса.
      const sh = height * 0.5;
      const sr = radius * 0.5 + 0.008;
      batch.add(new THREE.ConeGeometry(sr, sh, 8, 1), mats.snow, {
        pos: [pine.x, baseTier + height - sh / 2 + 0.002, pine.z],
      });
    }
    batch.add(snowGeo, mats.snow, {
      pos: [pine.x, baseY + 0.025, pine.z],
      rot: [0, random() * TAU, 0],
      scale: [r * 0.95, 0.055, r * 0.9],
    });
  }
  batch.build(group, { cast: true, receive: true });
  return group;
}

function buildFence(mats) {
  const group = new THREE.Group();
  group.name = 'garden-fence';
  const batch = new GeoBatch();
  const snowGeo = new THREE.SphereGeometry(1, 10, 6);
  const R = 1.105;
  const count = 13;
  const points = [];
  for (let i = 0; i < count; i++) {
    const a = THREE.MathUtils.degToRad(198 + (i / (count - 1)) * 144);
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    const y = terrainHeight(x, z);
    points.push([x, y, z, a]);
  }
  for (let i = 0; i < count; i++) {
    const [x, y, z, a] = points[i];
    const h = 0.22 + (i % 3) * 0.012;
    batch.add(new RoundedBoxGeometry(0.048, h, 0.055, 2, 0.011), mats.fenceWood, {
      pos: [x, y + h / 2 + 0.006, z],
      rot: [0, -a, 0],
    });
    // Заострённая шапочка-снежок.
    batch.add(snowGeo, mats.snow, {
      pos: [x, y + h + 0.022, z],
      rot: [0, -a, 0],
      scale: [0.043, 0.028, 0.047],
    });
    if (i < count - 1) {
      const [nx, ny, nz] = points[i + 1];
      for (const railY of [0.085, 0.155]) {
        addRod(batch, mats.fenceWood, [x, y + railY, z], [nx, ny + railY, nz], 0.013, 0.013, { radial: 6 });
      }
      // Снежная полоска на верхней перекладине.
      addRod(batch, mats.snow, [x, y + 0.17, z], [nx, ny + 0.17, nz], 0.017, 0.017, { radial: 6 });
    }
  }
  batch.build(group, { cast: true, receive: true });
  return group;
}

function buildShrubs(mats) {
  const group = new THREE.Group();
  group.name = 'snowy-shrubs';
  const batch = new GeoBatch();
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const random = rng(612);
  const spots = [
    [-0.84, 0.1, 0.09],
    [-0.67, 0.39, 0.066],
    [0.37, 0.08, 0.058],
    [0.88, 0.39, 0.06],
    [0.53, 0.68, 0.055],
    [-0.45, 0.55, 0.058],
  ];
  const greens = [0x153d31, 0x1c493a, 0x103329];
  for (const [cx, cz, sc] of spots) {
    const by = terrainHeight(cx, cz);
    for (let k = 0; k < 4; k++) {
      const a = random() * TAU;
      const rr = random() * sc * 0.65;
      const x = cx + Math.cos(a) * rr;
      const z = cz + Math.sin(a) * rr;
      const s = sc * (0.65 + random() * 0.6);
      const sy = s * (0.72 + random() * 0.25);
      batch.add(ico, mats.shrub, {
        pos: [x, by + sy * 0.68, z],
        rot: [random(), random() * TAU, random()],
        scale: [s, sy, s * 0.92],
      }, greens[(k + Math.floor(random() * 3)) % 3]);
      // Снежная подушка сверху.
      batch.add(ico, mats.snow, {
        pos: [x - s * 0.08, by + sy * 1.28, z + s * 0.04],
        rot: [random(), random() * TAU, random()],
        scale: [s * 0.76, sy * 0.4, s * 0.7],
      });
    }
  }
  batch.build(group, { cast: true, receive: true });
  return group;
}

function addGift(batch, mats, { x, z, w, h, d, rotY = 0, boxMat, ribbonMat }) {
  const y = terrainHeight(x, z) - 0.004;
  const anchor = makeMatrix({ pos: [x, y, z], rot: [0, rotY, 0] });
  const local = (t) => anchor.clone().multiply(makeMatrix(t));
  const addBox = (bw, bh, bd, pos, mat, rot = [0, 0, 0], opts = {}) => {
    const geo = opts.bevel ? new RoundedBoxGeometry(bw, bh, bd, 3, opts.bevel) : new THREE.BoxGeometry(bw, bh, bd);
    batch.add(geo, mat, local({ pos, rot }));
  };
  addBox(w, h, d, [0, h / 2 + 0.006, 0], boxMat, [0, 0, 0], { bevel: 0.012 });
  addBox(w + 0.018, 0.028, d + 0.018, [0, h + 0.01, 0], boxMat, [0, 0, 0], { bevel: 0.01 });
  // Ленты крест-накрест.
  addBox(0.03, h + 0.055, d + 0.014, [0, h / 2 + 0.016, 0], ribbonMat);
  addBox(w + 0.014, h + 0.055, 0.03, [0, h / 2 + 0.016, 0], ribbonMat);
  // Бант из двух петель и узелка.
  const topY = h + 0.032;
  for (const sx of [-1, 1]) {
    batch.add(new THREE.TorusGeometry(0.032, 0.011, 6, 14), ribbonMat, local({
      pos: [sx * 0.031, topY + 0.022, 0],
      rot: [0.28, 0, sx * 0.42],
      scale: [1.25, 0.82, 1],
    }));
  }
  batch.add(new THREE.SphereGeometry(0.02, 9, 7), ribbonMat, local({ pos: [0, topY + 0.02, 0] }));
  // Немного снега на крышке.
  batch.add(new THREE.SphereGeometry(1, 10, 6), mats.snow, local({
    pos: [-w * 0.24, h + 0.031, d * 0.2],
    scale: [w * 0.25, 0.022, d * 0.22],
  }));
}

function buildGifts(mats) {
  const group = new THREE.Group();
  group.name = 'wrapped-gifts';
  const batch = new GeoBatch();
  addGift(batch, mats, { x: 0.57, z: 0.045, w: 0.19, h: 0.13, d: 0.17, rotY: 0.34, boxMat: mats.giftRed, ribbonMat: mats.ribbonGold });
  addGift(batch, mats, { x: 0.668, z: 0.105, w: 0.125, h: 0.155, d: 0.12, rotY: -0.22, boxMat: mats.giftGreen, ribbonMat: mats.ribbonCream });
  addGift(batch, mats, { x: 0.872, z: 0.015, w: 0.145, h: 0.108, d: 0.13, rotY: 0.18, boxMat: mats.giftBlue, ribbonMat: mats.ribbonGold });
  addGift(batch, mats, { x: -0.105, z: 0.345, w: 0.115, h: 0.095, d: 0.11, rotY: -0.32, boxMat: mats.giftRed, ribbonMat: mats.ribbonCream });
  batch.build(group, { cast: true, receive: true });
  return group;
}

/* -------------------------------------------------------------------------- */
/*                             Дым из трубы (Points)                          */
/* -------------------------------------------------------------------------- */

function buildSmoke(source) {
  const count = 15;
  const random = rng(5150);
  const positions = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);
  const particles = [];
  for (let i = 0; i < count; i++) {
    particles.push({
      age: random() * 4.2,
      life: 3.2 + random() * 1.6,
      windX: 0.012 + random() * 0.018,
      windZ: (random() - 0.5) * 0.024,
      rise: 0.12 + random() * 0.075,
      phase: random() * TAU,
      size: 0.075 + random() * 0.045,
    });
  }
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    name: 'chimney-smoke',
    uniforms: { uHeightPx: { value: 900 } },
    vertexShader: [
      'uniform float uHeightPx;',
      'attribute float aAlpha;',
      'attribute float aSize;',
      'varying float vAlpha;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  vAlpha = aAlpha;',
      '  gl_PointSize = aSize * uHeightPx / max(0.1, -mv.z);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying float vAlpha;',
      'void main() {',
      '  vec2 p = gl_PointCoord * 2.0 - 1.0;',
      '  float r2 = dot(p, p);',
      '  if (r2 > 1.0) discard;',
      '  float body = exp(-r2 * 3.6) * (1.0 - r2);',
      '  vec3 col = mix(vec3(0.56, 0.62, 0.73), vec3(0.82, 0.84, 0.88), smoothstep(0.2, 0.9, r2));',
      '  gl_FragColor = vec4(col, body * vAlpha);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
  mat.userData.noCast = true;
  mat.userData.noReceive = true;
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.name = 'chimney-smoke';

  function update(dt, time, heightPx) {
    mat.uniforms.uHeightPx.value = heightPx;
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      p.age += dt;
      if (p.age > p.life) p.age -= p.life;
      const k = p.age / p.life;
      const i3 = i * 3;
      const sway = Math.sin(time * 0.75 + p.phase) * 0.025 * k;
      positions[i3] = source.x + p.windX * p.age + sway;
      positions[i3 + 1] = source.y + 0.02 + p.rise * p.age + 0.025 * Math.sin(time * 0.9 + p.phase) * k;
      positions[i3 + 2] = source.z + p.windZ * p.age + Math.cos(time * 0.6 + p.phase) * 0.02 * k;
      const fadeIn = Math.min(1, k / 0.16);
      const fadeOut = Math.pow(1 - k, 1.35);
      alphas[i] = fadeIn * fadeOut * 0.42;
      sizes[i] = p.size * (0.65 + k * 1.9);
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
  }

  return { points, update };
}

/* -------------------------------------------------------------------------- */
/*                                   Сборка                                   */
/* -------------------------------------------------------------------------- */

export function buildWorld(scene, { lowPower = false, reducedMotion = false, anisotropy = 4 } = {}) {
  const profile = {};
  const tick = (name, from) => {
    profile[name] = Math.round(performance.now() - from);
  };
  const tStart = performance.now();
  const tx = makeAllTextures(anisotropy);
  const mats = createMaterials(tx);
  tick('textures', tStart);
  const tBase = performance.now();

  const rig = new THREE.Group();
  rig.name = 'globe-rig';
  rig.rotation.order = 'YXZ';
  scene.add(rig);

  // Вся композиция — один жёсткий узел: стекло, подставка, снег и домик
  // вращаются, качаются и масштабируются вместе.
  const stage = new THREE.Group();
  stage.name = 'single-globe-assembly';
  rig.add(stage);

  const interior = new THREE.Group();
  interior.name = 'interior';
  stage.add(interior);

  const baseGroup = buildBase(mats, tx);
  stage.add(baseGroup);
  tick('base', tBase);

  const tGlass = performance.now();
  const glass = buildGlass();
  stage.add(glass.back, glass.front);
  tick('glass', tGlass);

  const tTerrain = performance.now();
  const terrain = buildTerrain(mats);
  interior.add(terrain);
  interior.add(buildSnowDriftsAndPath(mats));
  interior.add(buildPines(mats));
  interior.add(buildFence(mats));
  interior.add(buildShrubs(mats));
  interior.add(buildGifts(mats));
  tick('terrainAndProps', tTerrain);

  const tMain = performance.now();
  const house = buildHouse(mats);
  interior.add(house.group);
  const tree = buildTree(mats);
  interior.add(tree.group);
  const snowman = buildSnowman(mats);
  interior.add(snowman.group);
  tick('buildings', tMain);

  const tSmoke = performance.now();
  const smoke = buildSmoke(house.smokeSource);
  interior.add(smoke.points);
  tick('smoke', tSmoke);

  /* ---------------------------------- свет ---------------------------------- */

  const tLights = performance.now();
  const hemi = new THREE.HemisphereLight(0x9bc0ff, 0x1a1422, 0.95);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff0dc, 2.75);
  key.position.set(3.6, 5.6, 5.1);
  key.target.position.set(0, -0.1, 0);
  key.castShadow = true;
  const shadowSize = lowPower ? 768 : 1024;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  key.shadow.camera.left = -2.15;
  key.shadow.camera.right = 2.15;
  key.shadow.camera.top = 2.35;
  key.shadow.camera.bottom = -2.45;
  key.shadow.camera.near = 1.5;
  key.shadow.camera.far = 14;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 2.5;
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight(0x77a9ff, 2.35);
  rim.position.set(-4.3, 3.2, -4.4);
  rim.target.position.set(0, 0, 0);
  scene.add(rim, rim.target);

  const warmFill = new THREE.DirectionalLight(0xffbf86, 0.62);
  warmFill.position.set(-2.0, -1.6, 4.5);
  warmFill.target.position.set(0, -0.45, 0);
  scene.add(warmFill, warmFill.target);

  // Тёплые источники внутри шара движутся вместе с домиком.
  const windowLight = new THREE.PointLight(0xff9b47, 4.8, 3.9, 2.0);
  windowLight.position.copy(house.windowLightPos);
  stage.add(windowLight);

  const lanternLight = new THREE.PointLight(0xffb357, 1.35, 1.45, 2.0);
  lanternLight.position.copy(house.lanternLightPos);
  stage.add(lanternLight);

  const backLight = new THREE.PointLight(0xffa250, 1.9, 2.4, 2.0);
  backLight.position.copy(house.backLightPos);
  stage.add(backLight);
  tick('lights', tLights);

  let heightPx = 900;
  let elapsed = 0;

  function setViewport(hPx) {
    heightPx = hPx;
    tree.lightMaterial.uniforms.uHeightPx.value = hPx;
  }

  function update(dt, time) {
    elapsed = time;
    glass.uniforms.uTime.value = time;
    tree.lightMaterial.uniforms.uTime.value = time;
    smoke.update(dt, time, heightPx);

    // Живое, но очень деликатное мерцание тёплого света.
    const flicker = 0.95 + 0.045 * Math.sin(time * 2.35) + 0.02 * Math.sin(time * 7.9 + 1.2);
    windowLight.intensity = 4.8 * flicker;
    lanternLight.intensity = 1.35 * (0.92 + 0.08 * Math.sin(time * 3.1 + 0.5));
    backLight.intensity = 1.9 * flicker;
    mats.glowWarm.opacity = 0.55 + 0.045 * flicker;
    mats.glowLantern.opacity = 0.63 + 0.05 * Math.sin(time * 3.1 + 0.5);

    // Звезда на макушке ёлки дышит тёплым светом.
    const starPulse = 0.88 + 0.12 * Math.sin(time * 1.85);
    tree.starGlowMat.opacity = 0.7 + 0.16 * Math.sin(time * 1.85 + 0.4);
    tree.starGlow.scale.setScalar(0.7 + 0.055 * starPulse);
    const starScale = 0.97 + 0.035 * Math.sin(time * 1.85);
    tree.starMeshes[0].scale.setScalar(starScale);
    tree.starMeshes[1].scale.setScalar(starScale);
  }

  const tFinish = performance.now();
  tick('finish', tFinish);
  return {
    rig,
    stage,
    interior,
    terrain,
    mats,
    textures: tx,
    baseGroup,
    glass,
    house,
    tree,
    snowman,
    smoke,
    lights: { hemi, key, rim, warmFill, windowLight, lanternLight, backLight },
    profile,
    setViewport,
    update,
  };
}
