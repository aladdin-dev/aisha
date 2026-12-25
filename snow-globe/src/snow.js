import * as THREE from 'three';
import { GLOBE } from './config.js';
import { terrainHeight, surfaceHeight } from './terrain.js';
import { rng } from './textures.js';
import { SNOW_TUNING_DEFAULTS, normalizeSnowTuning } from './tuning.js';

const TAU = Math.PI * 2;

function snowflakeMaterial() {
  return new THREE.ShaderMaterial({
    name: 'snowflakes',
    uniforms: {
      uHeightPx: { value: 900 },
    },
    vertexShader: [
      'uniform float uHeightPx;',
      'attribute float aSize;',
      'attribute float aSeed;',
      'varying float vSeed;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  vSeed = aSeed;',
      '  gl_PointSize = clamp(aSize * uHeightPx / max(0.1, -mv.z), 1.5, 44.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying float vSeed;',
      'void main() {',
      '  vec2 p = gl_PointCoord * 2.0 - 1.0;',
      '  float r = length(p);',
      '  if (r > 1.0) discard;',
      '  float angle = atan(p.y, p.x);',
      '  float core = smoothstep(1.0, 0.18, r);',
      '  float arms = pow(max(0.0, cos(6.0 * angle + vSeed * 3.1)), 6.0);',
      '  arms *= smoothstep(1.0, 0.24, r) * smoothstep(0.08, 0.34, r);',
      '  float alpha = clamp(core * 0.9 + arms * 0.7, 0.0, 1.0);',
      '  vec3 col = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.975, 0.93), vSeed);',
      '  gl_FragColor = vec4(col, alpha * 0.96);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
}

function glintMaterial(glowTexture) {
  return new THREE.ShaderMaterial({
    name: 'snow-glints',
    uniforms: {
      uHeightPx: { value: 900 },
      uTime: { value: 0 },
    },
    vertexShader: [
      'uniform float uHeightPx;',
      'uniform float uTime;',
      'attribute float aSize;',
      'attribute float aPhase;',
      'varying float vTw;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  float s = sin(uTime * 1.15 + aPhase);',
      '  vTw = pow(max(0.0, s), 12.0);',
      '  gl_PointSize = aSize * uHeightPx / max(0.1, -mv.z);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying float vTw;',
      'void main() {',
      '  vec2 p = gl_PointCoord * 2.0 - 1.0;',
      '  float r2 = dot(p, p);',
      '  if (r2 > 1.0) discard;',
      '  float core = exp(-r2 * 9.0);',
      '  float rays = exp(-abs(p.x) * 16.0) * exp(-p.y * p.y * 14.0) + exp(-abs(p.y) * 16.0) * exp(-p.x * p.x * 14.0);',
      '  float a = clamp(core * 0.9 + rays * 0.5, 0.0, 1.0) * vTw;',
      '  gl_FragColor = vec4(vec3(1.0, 0.93, 0.78), a * 0.85);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

/**
 * Сотни лёгких снежинок: одна система частиц, один draw call, аналитическая
 * граница стекла и простая поверхность столкновений. Физика считается на CPU,
 * но на 800 частиц это меньше 0,15 мс на кадр.
 */
export function createSnow({ count = 800, reducedMotion = false, seed = 20261224, tuning = SNOW_TUNING_DEFAULTS } = {}) {
  const random = rng(seed);
  let tune = normalizeSnowTuning(tuning);
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  const phases = new Float32Array(count);
  const swirlK = new Float32Array(count);
  const settled = new Uint8Array(count);

  const maxR = GLOBE.particleRadius;
  const maxR2 = maxR * maxR;
  const groundY = GLOBE.groundY;
  const spawnTop = Math.min(1.05, maxR - 0.22);

  const randomDiskPoint = (maxRadius) => {
    const a = random() * TAU;
    const r = Math.sqrt(random()) * maxRadius;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    sizes[i] = 0.0168 + Math.pow(random(), 1.9) * 0.0168;
    seeds[i] = random();
    phases[i] = random() * TAU;
    swirlK[i] = random();

    const startsSettled = random() < 0.46;
    if (startsSettled) {
      let placed = false;
      for (let attempt = 0; attempt < 24 && !placed; attempt++) {
        const [x, z] = randomDiskPoint(GLOBE.rimRadius * 0.955);
        const y = surfaceHeight(x, z) + 0.005 + random() * 0.007;
        if (x * x + y * y + z * z <= (maxR - 0.006) ** 2) {
          positions[i3] = x;
          positions[i3 + 1] = y;
          positions[i3 + 2] = z;
          settled[i] = 1;
          placed = true;
        }
      }
      if (!placed) {
        positions[i3] = 0;
        positions[i3 + 1] = groundY + 0.03;
        positions[i3 + 2] = 0;
        settled[i] = 1;
      }
    } else {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let attempt = 0; attempt < 18; attempt++) {
        const yy = groundY + 0.35 + random() * (spawnTop - groundY - 0.35);
        const allowed = Math.sqrt(Math.max(0.01, maxR2 - yy * yy)) * 0.94;
        const [px, pz] = randomDiskPoint(allowed);
        const surf = surfaceHeight(px, pz) + 0.035;
        x = px;
        z = pz;
        y = Math.max(yy, surf);
        if (y * y + px * px + pz * pz < (maxR - 0.018) ** 2) break;
        y = Math.min(y, Math.sqrt(Math.max(0.02, (maxR - 0.02) ** 2 - px * px - pz * pz)));
      }
      positions[i3] = x;
      positions[i3 + 1] = Math.min(y, spawnTop + 0.16);
      positions[i3 + 2] = z;
      velocities[i3] = (random() - 0.5) * 0.1;
      velocities[i3 + 1] = -(0.09 + random() * 0.135) * tune.fallSpeed;
      velocities[i3 + 2] = (random() - 0.5) * 0.1;
    }
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const material = snowflakeMaterial();
  material.userData.noCast = true;
  material.userData.noReceive = true;
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.name = 'snowflakes';

  /* ------------------------- искорки на снежном покрове ------------------------- */

  const glintCount = 96;
  const glintPositions = new Float32Array(glintCount * 3);
  const glintSizes = new Float32Array(glintCount);
  const glintPhases = new Float32Array(glintCount);
  for (let i = 0; i < glintCount; i++) {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 8; k++) {
      const [px, pz] = randomDiskPoint(GLOBE.rimRadius * 0.9);
      if (Math.hypot(px, pz) < GLOBE.rimRadius * 0.9) {
        x = px;
        z = pz;
        break;
      }
    }
    glintPositions[i * 3] = x;
    glintPositions[i * 3 + 1] = terrainHeight(x, z) + 0.009;
    glintPositions[i * 3 + 2] = z;
    glintSizes[i] = 0.048 + random() * 0.05;
    glintPhases[i] = random() * TAU;
  }
  const glintGeo = new THREE.BufferGeometry();
  glintGeo.setAttribute('position', new THREE.BufferAttribute(glintPositions, 3));
  glintGeo.setAttribute('aSize', new THREE.BufferAttribute(glintSizes, 1));
  glintGeo.setAttribute('aPhase', new THREE.BufferAttribute(glintPhases, 1));
  const glintMat = glintMaterial();
  glintMat.userData.noCast = true;
  glintMat.userData.noReceive = true;
  const glints = new THREE.Points(glintGeo, glintMat);
  glints.frustumCulled = false;
  glints.renderOrder = 2;
  glints.name = 'snow-glints';

  const group = new THREE.Group();
  group.name = 'snow-system';
  group.add(glints, points);

  let swirlTime = 99;
  let vortexDuration = 0;
  let settleAge = 99;
  let manualSettleAge = 99;
  let lastPhase = 'calm';
  let peakSpeed2 = 0;
  let wallHits = 0;
  let maxWallImpact = 0;
  let floorBounces = 0;
  let elapsed = 0;
  let shakeCount = 0;
  let energy = 0;
  const strengthScale = reducedMotion ? 0.52 : 1;
  const bounds = { minY: groundY, maxY: spawnTop, maxRadius: maxR };

  function shake(strength = 1) {
    const k = strength * strengthScale * tune.shakePower;
    swirlTime = 0;
    settleAge = 0;
    manualSettleAge = 99;
    peakSpeed2 = 0;
    wallHits = 0;
    maxWallImpact = 0;
    floorBounces = 0;
    vortexDuration = reducedMotion ? Math.min(tune.vortexSeconds, 2.8) : tune.vortexSeconds;
    shakeCount++;
    energy = k;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const x = positions[i3];
      const y = positions[i3 + 1];
      const z = positions[i3 + 2];
      const sk = swirlK[i];
      const ph = phases[i];
      const wasResting = Boolean(settled[i]);
      settled[i] = 0;
      const rad = Math.hypot(x, z);
      const inv = 1 / Math.max(rad, 0.09);
      const tx = -z * inv;
      const tz = x * inv;
      // Большая часть потока закручивается в одну сторону, часть — в другую:
      // вихрь остаётся узнаваемым, но становится хаотичнее.
      const direction = sk < 0.72 ? 1 : -1;
      const spin = (1.25 + sk * 1.75) * direction * k;
      const inward = 0.12 + sk * 0.08;
      const jx = Math.sin(ph * 2.7 + i * 1.31);
      const jz = Math.cos(ph * 1.9 + i * 0.73);
      if (wasResting || Math.abs(velocities[i3 + 1]) < 0.22) {
        velocities[i3] = tx * spin - x * inward * k + jx * 0.7 * k;
        velocities[i3 + 1] = (0.62 + sk * 1.46 + 0.16 * jz) * k;
        velocities[i3 + 2] = tz * spin - z * inward * k + jz * 0.7 * k;
      } else {
        velocities[i3] = velocities[i3] * 0.42 + tx * spin * 0.6 + jx * 0.5 * k;
        velocities[i3 + 1] = Math.max(velocities[i3 + 1], 0) * 0.35 + (0.82 + sk * 1.08) * k;
        velocities[i3 + 2] = velocities[i3 + 2] * 0.42 + tz * spin * 0.6 + jz * 0.5 * k;
      }
    }
  }

  function update(dt, time, motion = null) {
    const step = Math.min(dt, 0.032);
    elapsed += step;
    material.uniforms.uHeightPx.value = heightPx;
    glintMat.uniforms.uHeightPx.value = heightPx;
    glintMat.uniforms.uTime.value = time;

    const active = swirlTime < vortexDuration;
    if (active) {
      swirlTime += step;
      settleAge = 0;
    } else if (vortexDuration > 0) {
      settleAge += step;
    }
    const t = swirlTime;
    const rmFactor = reducedMotion ? 0.55 : 1;

    // Ручное вращение/наклон: мышь или палец «зацепляет» снег и раскручивает
    // его в локальных координатах шара.
    let manualActivity = 0;
    let mwx = 0;
    let mwy = 0;
    let mwz = 0;
    let mSpeed = 0;
    if (!active && motion && motion.omegaLocal) {
      mwx = motion.omegaLocal.x;
      mwy = motion.omegaLocal.y;
      mwz = motion.omegaLocal.z;
      mSpeed = Math.hypot(mwx, mwy, mwz);
      const ms = Math.min(1, Math.max(0, (mSpeed - 0.45) / 2.75));
      manualActivity = ms * ms * (3 - 2 * ms);
    }
    const manualActive = manualActivity > 0.035;
    if (manualActive) manualSettleAge = 0;
    else if (manualSettleAge < 10) manualSettleAge += step;

    let lift = 0;
    let swirlOmega = 0;
    let turbAmp = 0;
    let wind = 0;
    if (active) {
      // Ветер стихает плавно заданное число секунд до конца вихря: частицы
      // перестают получать энергию и тормозятся сопротивлением.
      const windDown = Math.max(0.1, Math.min(tune.windDownSeconds, vortexDuration * 0.5));
      const rawWind = Math.max(0, Math.min(1, (vortexDuration - t) / windDown));
      wind = rawWind * rawWind * (3 - 2 * rawWind);
      lift = 1.42 * Math.exp(-t * 1.85) * energy * rmFactor * wind;
      swirlOmega = 1.72 * Math.exp(-t * 0.32) * energy * rmFactor * wind;
      turbAmp = 2.05 * Math.exp(-t * 0.28) * energy * (reducedMotion ? 0.62 : 1) * wind;
    }

    // В спокойном состоянии и при оседании после встряхивания/жеста снег
    // почти не разгоняется: при 1× терминальная скорость ≈0,166 ед./с. Сразу после
    // активной фазы короткий «воздушный амортизатор» гасит оставшуюся
    // скорость, не добавляя ускорения вниз. Ручной захват (manualActive)
    // остался прежним.
    const stormCushion = !active && !manualActive && vortexDuration > 0 && settleAge < 1.35;
    const manualCushion = !active && !manualActive && manualSettleAge < tune.gestureDampingSeconds;
    const airCushion = stormCushion || manualCushion;
    lastPhase = active ? 'storm' : manualActive ? 'manual' : airCushion ? 'airCushion' : 'calm';
    // В активном вихре действует полная сила тяжести −0,86; к концу вихря
    // wind плавно убирает подъём, турбулентность и вихревое поле и возвращает
    // спокойную гравитацию (масштабированную скоростью падения), а
    // сопротивление растёт до амортизатора (масштабированного «силой торможения»).
    const calmGravity = -0.078 * tune.fallSpeed;
    const cushionDragX = 0.72 + (1.35 - 0.72) * tune.damping;
    const cushionDragY = 0.47 + (4.2 - 0.47) * tune.damping;
    const gravity = active ? calmGravity + (-0.86 - calmGravity) * wind : manualActive ? -0.24 : calmGravity;
    const drag = Math.exp(-(active ? 0.32 + (1 - wind) * (cushionDragX - 0.32) : manualActive ? 0.5 : airCushion ? cushionDragX : 0.72) * step);
    const dragY = Math.exp(-(active ? 0.16 + (1 - wind) * (cushionDragY - 0.16) : manualActive ? 0.55 : airCushion ? cushionDragY : 0.47) * step);
    const flutter = active ? 0.4 + (1 - wind) * -0.3 : manualActive ? 0.62 : airCushion ? 0.1 : 0.34;
    const coupling = 1 - Math.exp(-(2.6 + 1.8 * manualActivity) * step);
    const manualTurb = manualActivity * Math.min(1.65, mSpeed * 0.42);
    const manualLift = manualActivity * Math.min(1.4, mSpeed * 0.35) * 0.32;
    let moved = false;

    for (let i = 0; i < count; i++) {
      const wasSettled = settled[i] === 1;
      if (wasSettled) {
        if (!manualActive) continue;
        settled[i] = 0;
      }

      const i3 = i * 3;
      let x = positions[i3];
      let y = positions[i3 + 1];
      let z = positions[i3 + 2];
      let vx = velocities[i3];
      let vy = velocities[i3 + 1];
      let vz = velocities[i3 + 2];
      const sk = swirlK[i];
      const ph = phases[i];

      if (manualActive) {
        if (wasSettled) {
          vy += (0.3 + sk * 0.55) * manualActivity * (0.8 + Math.min(1.25, mSpeed * 0.26));
        }
        const tx = mwy * z - mwz * y;
        const ty = mwz * x - mwx * z;
        const tz = mwx * y - mwy * x;
        vx += (tx * 0.86 - vx) * coupling;
        vy += (ty * 0.62 - vy) * coupling * 0.85;
        vz += (tz * 0.86 - vz) * coupling;
        // Центростремительная составляющая считается по уже набранной
        // тангенциальной скорости, а не по целевой: иначе при резком рывке
        // снежинки стягивались бы к оси вращения. Лёгкая тяга к центру
        // помогает им отойти от стекла и занять весь объём.
        const radXZ = Math.hypot(x, z);
        if (radXZ > 0.08) {
          const ttx = -z / radXZ;
          const ttz = x / radXZ;
          const vTangential = vx * ttx + vz * ttz;
          const centr = Math.min(18, (vTangential * vTangential) / radXZ) * 0.9 * manualActivity;
          vx -= (x / radXZ) * centr * step;
          vz -= (z / radXZ) * centr * step;
        }
        vx -= x * 0.24 * manualActivity * step;
        vz -= z * 0.24 * manualActivity * step;
        vx += (Math.sin(time * 6.7 + ph * 4.1 + y * 4.5) + 0.4 * Math.cos(time * 4.9 + sk * 17.0)) * manualTurb * 0.95 * step;
        vz += (Math.cos(time * 6.1 + ph * 3.7 + z * 4.8) + 0.4 * Math.sin(time * 5.3 + sk * 23.0)) * manualTurb * 0.95 * step;
        vy += (0.36 + 0.44 * Math.sin(time * 7.4 + ph * 3.3 + x * 4.2)) * manualLift * step;
      }

      // Медленное «дыхание» воздуха и лёгкое покачивание.
      const flutterX = Math.sin(time * 1.12 + ph * 1.7 + y * 2.1) * 0.17 + Math.sin(time * 0.43 + sk * 19.0) * 0.07;
      const flutterZ = Math.cos(time * 0.97 + ph * 1.3 + x * 1.9) * 0.17;
      vx += flutterX * flutter * step;
      vz += flutterZ * flutter * step;
      vy += gravity * step;

      if (active) {
        const rad = Math.hypot(x, z);
        const inv = 1 / Math.max(rad, 0.1);
        const tx = -z * inv;
        const tz = x * inv;
        vy += lift * (0.68 + sk * 0.6) * step;
        // Вихревое поле задаёт не бесконечно растущую скорость, а целевую
        // угловую скорость. Центростремительная сила искривляет траектории
        // внутри объёма, поэтому снежинки кружат по разным орбитам, а не
        // прилипают к стеклу.
        const spinSign = sk < 0.72 ? 1 : -1;
        const targetTangential = swirlOmega * (0.64 + sk * 0.48) * spinSign * rad;
        const currentTangential = vx * tx + vz * tz;
        const tangentialBlend = 1 - Math.exp(-2.8 * step);
        vx += tx * (targetTangential - currentTangential) * tangentialBlend;
        vz += tz * (targetTangential - currentTangential) * tangentialBlend;
        const centripetal = (targetTangential * targetTangential) / Math.max(rad, 0.24) * 0.94;
        vx -= x * (centripetal / Math.max(rad, 0.1)) * step;
        vz -= z * (centripetal / Math.max(rad, 0.1)) * step;
        vx -= x * 0.42 * step;
        vz -= z * 0.42 * step;
        // Объёмная турбулентность: потоки бьют во все три оси, а «дыхание»
        // радиуса не даёт снегу прилипать к стеклу и заполняет весь шар.
        const tf = turbAmp * (0.55 + sk * 0.65);
        vx += (Math.sin(time * 2.6 + ph * 4.7 + y * 3.8) + 0.55 * Math.cos(time * 4.1 + ph * 2.1 + z * 4.3)) * tf * step;
        vy += (Math.sin(time * 3.1 + ph * 3.9 + z * 3.2) + 0.5 * Math.cos(time * 2.2 + ph * 5.3 + x * 3.1)) * tf * 0.76 * step;
        vz += (Math.cos(time * 2.3 + ph * 4.1 + x * 4.2) + 0.55 * Math.sin(time * 4.5 + ph * 2.7 + y * 3.4)) * tf * step;
        const radialWave = Math.sin(time * 1.35 + ph * 5.0 + y * 2.0) * tf * 0.42;
        vx += x * radialWave * step;
        vy += y * radialWave * 0.55 * step;
        vz += z * radialWave * step;
      }

      vx *= drag;
      vz *= drag;
      vy *= dragY;

      const speed2 = vx * vx + vy * vy + vz * vz;
      // Умеренное встряхивание: активный вихрь не разгоняет снежинки
      // быстрее 2,0 ед./с (в спокойном режиме лимит прежний — 6).
      const speedLimit = active ? tune.vortexMaxSpeed : 6;
      if (speed2 > speedLimit * speedLimit) {
        const s = speedLimit / Math.sqrt(speed2);
        vx *= s;
        vy *= s;
        vz *= s;
      }

      x += vx * step;
      y += vy * step;
      z += vz * step;

      // Стекло: каждая снежинка обязательно остаётся внутри сферы.
      let r2 = x * x + y * y + z * z;
      if (r2 > maxR2) {
        const r = Math.sqrt(r2);
        const nx = x / r;
        const ny = y / r;
        const nz = z / r;
        x = nx * maxR;
        y = ny * maxR;
        z = nz * maxR;
        const vn = vx * nx + vy * ny + vz * nz;
        if (vn > 0) {
          wallHits++;
          if (vn > maxWallImpact) maxWallImpact = vn;
          vx -= 1.5 * vn * nx;
          vy -= 1.5 * vn * ny;
          vz -= 1.5 * vn * nz;
          vx *= 0.94;
          vy *= 0.94;
          vz *= 0.94;
        }
        r2 = maxR2;
      }

      // Снежный покров, крыша, ёлка, снеговик. Лежащий снег может скользить
      // по поверхности, пока не потеряет скорость, — это важно для ручного
      // вращения и наклона.
      const floor = surfaceHeight(x, z) + 0.0045 + sizes[i] * 0.08;
      if (y <= floor) {
        y = floor;
        if (vy < 0) vy = 0;
        const horizontal2 = vx * vx + vz * vz;
        if (horizontal2 > 0.028) {
          const friction = Math.exp(-(manualActive ? 2.8 : active ? 1.9 : 4.2) * step);
          vx *= friction;
          vz *= friction;
        } else {
          vx = 0;
          vz = 0;
          settled[i] = 1;
        }
      }

      const speedNow2 = vx * vx + vy * vy + vz * vz;
      if (speedNow2 > peakSpeed2) peakSpeed2 = speedNow2;
      positions[i3] = x;
      positions[i3 + 1] = y;
      positions[i3 + 2] = z;
      velocities[i3] = vx;
      velocities[i3 + 1] = vy;
      velocities[i3 + 2] = vz;
      moved = true;
    }

    if (active || moved) posAttr.needsUpdate = true;
  }

  let heightPx = 900;
  function setViewport(heightInPx) {
    heightPx = heightInPx;
    material.uniforms.uHeightPx.value = heightPx;
    glintMat.uniforms.uHeightPx.value = heightPx;
  }

  function getStats() {
    let settledCount = 0;
    let inAir = 0;
    let maxRadius = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    let innerAir = 0;
    let nearWallAir = 0;
    let lowAir = 0;
    let highAir = 0;
    let fallSpeedSum = 0;
    let fallSpeedN = 0;
    let fallSpeedMax = 0;
    let speedNowMax = 0;
    for (let i = 0; i < count; i++) {
      const isSettled = Boolean(settled[i]);
      if (isSettled) settledCount++;
      else inAir++;
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const z = positions[i * 3 + 2];
      const r = Math.hypot(x, y, z);
      if (r > maxRadius) maxRadius = r;
      const sp2 = velocities[i * 3] ** 2 + velocities[i * 3 + 1] ** 2 + velocities[i * 3 + 2] ** 2;
      if (sp2 > speedNowMax) speedNowMax = sp2;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (!isSettled) {
        if (r < 1.27) innerAir++;
        if (r > 1.42) nearWallAir++;
        if (y < 0.1) lowAir++;
        if (y > 0.8) highAir++;
        const downSpeed = -velocities[i * 3 + 1];
        if (downSpeed > 0) {
          fallSpeedSum += downSpeed;
          fallSpeedN++;
          if (downSpeed > fallSpeedMax) fallSpeedMax = downSpeed;
        }
      }
    }
    return {
      count,
      settled: settledCount,
      inAir,
      maxRadius,
      boundary: maxR,
      minY,
      maxY,
      groundY,
      active: swirlTime < vortexDuration,
      phase: lastPhase,
      swirlTime,
      shakeCount,
      innerAir,
      nearWallAir,
      lowAir,
      highAir,
      fallSpeedAvg: fallSpeedN ? fallSpeedSum / fallSpeedN : 0,
      fallSpeedMax,
      speedMax: Math.sqrt(speedNowMax),
      speedPeak: Math.sqrt(peakSpeed2),
      wallHits,
      maxWallImpact,
      floorBounces,
    };
  }

  function getTuning() {
    return { ...tune };
  }

  function setTuning(next) {
    tune = normalizeSnowTuning(next);
    return getTuning();
  }

  return {
    group,
    points,
    geometry,
    material,
    glints,
    glintMat,
    setViewport,
    shake,
    update,
    getStats,
    getTuning,
    setTuning,
    bounds,
  };
}
