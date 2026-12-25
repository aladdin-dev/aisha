import '@fontsource/cormorant-garamond/cyrillic-500.css';
import '@fontsource/cormorant-garamond/cyrillic-500-italic.css';
import '@fontsource/cormorant-garamond/cyrillic-600.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/manrope/cyrillic-400.css';
import '@fontsource/manrope/cyrillic-500.css';
import '@fontsource/manrope/cyrillic-600.css';
import '@fontsource/manrope/cyrillic-700.css';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-700.css';
import './styles.css';

import * as THREE from 'three';
import { GLOBE } from './config.js';
import { buildWorld } from './world.js';
import { createSnow } from './snow.js';
import { GlobeController } from './controls.js';
import { rng } from './textures.js';
import { loadSnowTuning } from './tuning.js';
import { initSnowSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const canvas = $('scene');
const loader = $('loader');
const fallback = $('fallback');
const fallbackText = $('fallback-text');
const ui = {
  shakeBtn: $('shake-btn'),
  zoomInBtn: $('zoom-in'),
  zoomOutBtn: $('zoom-out'),
  zoomReadout: $('zoom-readout'),
  resetBtn: $('reset-btn'),
  hint: $('hint'),
};

const bootStart = performance.now();
const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;

/* --------------------------- звёздная пыль на фоне -------------------------- */

function populateStars() {
  const host = $('stars');
  if (!host) return;
  const random = rng(20261224);
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 64; i++) {
    const s = document.createElement('i');
    s.className = 'star';
    const size = 1 + Math.pow(random(), 2.2) * 1.9;
    s.style.left = `${(random() * 100).toFixed(2)}%`;
    s.style.top = `${(random() * 100).toFixed(2)}%`;
    s.style.width = `${size.toFixed(2)}px`;
    s.style.height = `${size.toFixed(2)}px`;
    s.style.setProperty('--o', (0.22 + random() * 0.54).toFixed(2));
    s.style.setProperty('--dur', `${(3.4 + random() * 5.8).toFixed(2)}s`);
    s.style.setProperty('--delay', `${(-random() * 9).toFixed(2)}s`);
    fragment.appendChild(s);
  }
  // Несколько крупных боке-бликов, размытых атмосферой.
  const bokeh = [
    [8, 20, 68],
    [87, 15, 88],
    [78, 72, 60],
    [15, 76, 74],
    [64, 7, 46],
  ];
  for (const [left, top, size] of bokeh) {
    const s = document.createElement('i');
    s.className = 'star star--bokeh';
    s.style.left = `${left}%`;
    s.style.top = `${top}%`;
    s.style.width = `${size}px`;
    s.style.height = `${size}px`;
    s.style.setProperty('--dur', `${(8 + random() * 6).toFixed(2)}s`);
    s.style.setProperty('--delay', `${(-random() * 10).toFixed(2)}s`);
    fragment.appendChild(s);
  }
  host.appendChild(fragment);
}

function showFallback(error) {
  console.error('Снежный шар: не удалось запустить сцену —', error);
  window.__SNOW_GLOBE_ERROR__ = String(error?.stack || error?.message || error || 'unknown');
  loader?.classList.add('is-done');
  if (fallback) fallback.hidden = false;
  if (fallbackText) {
    const hasWebGL = (() => {
      try {
        const test = document.createElement('canvas');
        return Boolean(test.getContext('webgl2') || test.getContext('webgl'));
      } catch {
        return false;
      }
    })();
    fallbackText.textContent = hasWebGL
      ? 'Не получилось запустить объёмную сцену. Попробуйте обновить страницу или открыть её в другом современном браузере.'
      : 'Для объёмного снежного шара нужен WebGL. Обновите браузер или включите аппаратное ускорение.';
  }
  app?.classList.add('has-fallback');
}

function webglRendererName(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return String(gl.getParameter(gl.RENDERER) || '');
  } catch {
    return '';
  }
}

async function boot() {
  populateStars();
  const timings = {};
  const mark = (name) => {
    timings[name] = Math.round(performance.now() - bootStart);
  };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch (error) {
    showFallback(error);
    return;
  }

  const gl = renderer.getContext();
  if (!gl) {
    showFallback(new Error('WebGL context is unavailable'));
    return;
  }

  const gpuName = webglRendererName(gl);
  const softwareGl = /swiftshader|llvmpipe|software/i.test(gpuName);
  const lowPower =
    coarsePointer ||
    Math.min(window.innerWidth, window.innerHeight) < 640 ||
    (navigator.hardwareConcurrency || 8) <= 4 ||
    (navigator.deviceMemory || 8) <= 4 ||
    softwareGl;

  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.09;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  mark('renderer');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(25, 1, 0.1, 80);

  // Шрифты нужны не только интерфейсу, но и для гравировки на латунной табличке.
  try {
    await Promise.race([
      document.fonts.ready,
      delay(700),
    ]);
  } catch {
    /* если шрифт не успел — используем системный serif */
  }
  mark('fonts');

  // Фиксированное значение: первый вызов getMaxAnisotropy() на ANGLE/D3D11
  // может занимать около секунды, а визуальная разница между 4× и 8× мала.
  const anisotropy = lowPower ? 2 : 4;
  const world = buildWorld(scene, { lowPower, reducedMotion, anisotropy });
  mark('world');
  const snowCount = lowPower ? 720 : 960;
  const initialTuning = loadSnowTuning();
  const snow = createSnow({ count: snowCount, reducedMotion, seed: 20261224, tuning: initialTuning });
  world.stage.add(snow.group);
  mark('snow');

  const controller = new GlobeController({
    camera,
    canvas,
    rig: world.rig,
    snow,
    ui,
    reducedMotion,
  });
  mark('controller');
  const settingsPanel = initSnowSettings({
    initial: initialTuning,
    onChange: (next) => snow.setTuning(next),
  });

  /* ------------------------- размер, DPR и адаптивное качество ------------------------ */

  const maxDpr = lowPower ? 1.75 : 2;
  let quality = 1;
  let baseDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  let currentDpr = baseDpr;
  let lastW = 0;
  let lastH = 0;
  let lastDprApplied = 0;
  let adaptiveResizePending = false;

  function applySize(force = false) {
    const rect = app.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth || 1));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight || 1));
    baseDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const minDpr = Math.min(baseDpr, lowPower ? 0.82 : 0.88);
    currentDpr = Math.round(Math.min(baseDpr, Math.max(minDpr, baseDpr * quality)) * 100) / 100;
    if (!force && w === lastW && h === lastH && Math.abs(currentDpr - lastDprApplied) < 0.005) return;
    lastW = w;
    lastH = h;
    lastDprApplied = currentDpr;
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(w, h, false);
    controller.resize(w, h);
    const heightPx =
      renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(controller.fov) / 2));
    world.setViewport(heightPx);
    snow.setViewport(heightPx);
  }

  applySize(true);
  mark('resized');
  window.addEventListener('resize', () => applySize(), { passive: true });
  window.addEventListener('orientationchange', () => window.setTimeout(() => applySize(true), 160), {
    passive: true,
  });
  window.visualViewport?.addEventListener('resize', () => applySize(), { passive: true });
  if ('ResizeObserver' in window) {
    let resizeRaf = 0;
    const observer = new ResizeObserver(() => {
      if (resizeRaf) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0;
        applySize();
      });
    });
    observer.observe(app);
  }

  /* ---------------------------------- цикл ---------------------------------- */

  mark('listeners');
  let simTime = 0;
  let lastFrame = performance.now();
  let readyShown = false;
  let rafId = 0;
  let graceUntil = performance.now() + 1400;
  let lastAdapt = performance.now();
  let accumTime = 0;
  let accumFrames = 0;
  const perf = {
    fps: 60,
    measuredFps: 60,
    avgFrameMs: 16.7,
    frames: 0,
    quality,
    dpr: currentDpr,
    lastAdaptAt: 0,
    adaptCount: 0,
  };

  function trackPerformance(rawDt, now) {
    if (rawDt > 0.35 || now < graceUntil) {
      lastFrame = now;
      return;
    }
    accumTime += rawDt;
    accumFrames++;
    if (accumTime >= 0.65) {
      const measured = accumFrames / accumTime;
      perf.measuredFps = measured;
      perf.fps = perf.fps * 0.45 + measured * 0.55;
      perf.avgFrameMs = 1000 / Math.max(1, measured);
      accumTime = 0;
      accumFrames = 0;
      perf.quality = quality;
      perf.dpr = currentDpr;
      if (now - lastAdapt > 2600 && perf.fps < 43 && quality > 0.56 && now > graceUntil + 1200) {
        quality = Math.max(0.56, Number((quality - (perf.fps < 31 ? 0.2 : 0.12)).toFixed(2)));
        lastAdapt = now;
        perf.lastAdaptAt = now;
        perf.adaptCount++;
        // Размер буфера меняем в начале следующего кадра, до render().
        // Иначе resize очищает canvas уже после отрисовки, и на медленном
        // устройстве между кадрами видна короткая вспышка/пустой кадр.
        adaptiveResizePending = true;
        perf.quality = quality;
        perf.dpr = currentDpr;
      }
    }
  }

  function frame(now) {
    rafId = window.requestAnimationFrame(frame);
    const rawDt = (now - lastFrame) / 1000;
    lastFrame = now;
    if (document.hidden) return;
    if (adaptiveResizePending) {
      adaptiveResizePending = false;
      applySize(true);
      perf.quality = quality;
      perf.dpr = currentDpr;
    }
    const dt = Math.min(0.05, Math.max(0.0001, rawDt));
    simTime += dt;

    controller.update(dt, simTime);
    world.update(dt, simTime);
    snow.update(dt, simTime, controller.snowMotion);
    renderer.render(scene, camera);

    if (!readyShown) {
      readyShown = true;
      timings.ready = Math.round(performance.now() - bootStart);
      app.classList.add('is-ready');
      loader.classList.add('is-done');
      window.setTimeout(() => {
        loader.style.display = 'none';
      }, 950);
      graceUntil = performance.now() + 1400;
      perf.quality = quality;
      perf.dpr = currentDpr;
    }
    perf.frames++;
    trackPerformance(rawDt, now);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      lastFrame = performance.now();
      accumTime = 0;
      accumFrames = 0;
      graceUntil = performance.now() + 600;
    }
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    window.cancelAnimationFrame(rafId);
    showFallback(new Error('WebGL context lost'));
  });

  /* ---------------------------- отладочный интерфейс --------------------------- */

  const initMs = Math.round(performance.now() - bootStart);
  mark('init');
  const debug = {
    version: '2.0.0',
    renderer,
    scene,
    camera,
    world,
    snow,
    controller,
    settingsPanel,
    ui,
    reducedMotion,
    lowPower,
    gpuName,
    timings,
    shake: () => controller.triggerShake(),
    reset: () => controller.resetView(),
    setTuning: (next) => snow.setTuning(next),
    setZoom: (z, sx = null, sy = null) => {
      controller.zoomAnim = null;
      let nx = 0;
      let ny = 0;
      if (sx !== null && sy !== null) [nx, ny] = controller._clientToNdc(sx, sy);
      controller._setZoomAt(z, nx, ny);
    },
    setYaw: (yaw) => {
      controller.yaw = yaw;
      controller.yawVel = 0;
      controller.update(0, 0);
    },
    getState: () => {
      const rim = (() => {
        const pos = world.terrain.geometry.attributes.position;
        const ringSeg = 100;
        const rings = 32;
        let minY = Infinity;
        let maxY = -Infinity;
        const start = rings * (ringSeg + 1);
        for (let i = 0; i <= ringSeg; i++) {
          const y = pos.getY(start + i);
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        return { minY, maxY, groundY: GLOBE.groundY, sameLevel: Math.abs(maxY - GLOBE.groundY) < 1e-4 && Math.abs(minY - GLOBE.groundY) < 1e-4 };
      })();
      return {
        version: debug.version,
        ready: readyShown,
        initMs,
        timings,
        worldBuildProfile: world.profile,
        lowPower,
        softRenderer: softwareGl,
        gpuName,
        reducedMotion,
        counts: { snow: snow.getStats().count, garlandLights: world.tree.lightCount },
        tuning: snow.getTuning(),
        settingsOpen: settingsPanel?.isOpen?.() ?? false,
        zoom: controller.zoom,
        pan: { x: controller.panX, y: controller.panY },
        yaw: controller.yaw,
        yawVel: controller.yawVel,
        tiltX: controller.tiltX,
        rockT: controller.rockT,
        manualMotion: {
          strength: controller.snowMotion.strength,
          omega: controller.snowMotion.omegaLocal.toArray(),
        },
        rig: {
          rotation: { x: world.rig.rotation.x, y: world.rig.rotation.y, z: world.rig.rotation.z },
          position: { x: world.rig.position.x, y: world.rig.position.y, z: world.rig.position.z },
        },
        singleAssembly:
          world.baseGroup.parent === world.stage &&
          world.glass.front.parent === world.stage &&
          world.glass.back.parent === world.stage &&
          snow.group.parent === world.stage &&
          world.house.group.parent === world.interior,
        boundary: rim,
        geometry: {
          glassRadius: GLOBE.radius,
          rimRadius: GLOBE.rimRadius,
          groundY: GLOBE.groundY,
          baseBottom: GLOBE.baseBottom,
        },
        snow: snow.getStats(),
        tree: { starOpacity: world.tree.starGlowMat.opacity, lightsTime: world.tree.lightMaterial.uniforms.uTime.value },
        render: {
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          points: renderer.info.render.points,
          lines: renderer.info.render.lines,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
        },
        perf: {
          fps: Math.round(perf.fps * 10) / 10,
          measuredFps: Math.round(perf.measuredFps * 10) / 10,
          avgFrameMs: Math.round(perf.avgFrameMs * 10) / 10,
          frames: perf.frames,
          dpr: currentDpr,
          baseDpr,
          quality,
          adaptCount: perf.adaptCount,
        },
        viewport: { w: lastW, h: lastH },
        camera: {
          x: camera.position.x,
          y: camera.position.y,
          z: camera.position.z,
          aspect: camera.aspect,
          fov: camera.fov,
          fitDist: controller.fitDist,
        },
        ui: {
          zoomLabel: ui.zoomReadout.textContent,
          hintHidden: ui.hint.classList.contains('is-hidden'),
          shakeActive: ui.shakeBtn.classList.contains('is-active'),
          zoomOutDisabled: ui.zoomOutBtn.disabled,
          zoomInDisabled: ui.zoomInBtn.disabled,
        },
      };
    },
    projectPoint: (x, y, z) => {
      const p = new THREE.Vector3(x, y, z).project(camera);
      return { x: (p.x * 0.5 + 0.5) * lastW, y: (-p.y * 0.5 + 0.5) * lastH, ndcX: p.x, ndcY: p.y };
    },
    screenMetrics: () => {
      const project = (x, y, z) => {
        const p = new THREE.Vector3(x, y, z).project(camera);
        return { x: (p.x * 0.5 + 0.5) * lastW, y: (-p.y * 0.5 + 0.5) * lastH };
      };
      const box = (points) => {
        let left = Infinity;
        let right = -Infinity;
        let top = Infinity;
        let bottom = -Infinity;
        for (const p of points) {
          const q = project(...p);
          left = Math.min(left, q.x);
          right = Math.max(right, q.x);
          top = Math.min(top, q.y);
          bottom = Math.max(bottom, q.y);
        }
        return {
          left,
          right,
          top,
          bottom,
          width: right - left,
          height: bottom - top,
          cx: (left + right) / 2,
          cy: (top + bottom) / 2,
        };
      };
      // Сфера стекла вращательно симметрична, поэтому её экранные габариты
      // точно задаются шестью крайними точками.
      const R = GLOBE.radius;
      const globe = box([
        [0, 0, 0],
        [R, 0, 0],
        [-R, 0, 0],
        [0, R, 0],
        [0, -R, 0],
        [0, 0, R],
        [0, 0, -R],
      ]);
      const B = 1.7;
      const assembly = box([
        [-B, GLOBE.baseBottom, -B],
        [B, GLOBE.baseBottom, -B],
        [-B, GLOBE.baseBottom, B],
        [B, GLOBE.baseBottom, B],
        [-B, R, -B],
        [B, R, -B],
        [-B, R, B],
        [B, R, B],
      ]);
      const center = project(0, 0, 0);
      return { globe, assembly, center, viewport: { w: lastW, h: lastH } };
    },
    trueBounds: () => {
      world.stage.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      const v = new THREE.Vector3();
      world.stage.traverse((obj) => {
        const isMesh = obj.isMesh && obj.geometry?.attributes?.position && obj.visible;
        const isPoints = obj.isPoints && obj.geometry?.attributes?.position && obj.visible;
        if (!isMesh && !isPoints) return;
        const attr = obj.geometry.attributes.position;
        const step = isPoints ? 1 : Math.max(1, Math.floor(attr.count / 9000));
        for (let i = 0; i < attr.count; i += step) {
          v.fromBufferAttribute(attr, i).applyMatrix4(obj.matrixWorld).project(camera);
          const sx = (v.x * 0.5 + 0.5) * lastW;
          const sy = (-v.y * 0.5 + 0.5) * lastH;
          if (sx < left) left = sx;
          if (sx > right) right = sx;
          if (sy < top) top = sy;
          if (sy > bottom) bottom = sy;
        }
      });
      return { left, right, top, bottom, width: right - left, height: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 };
    },
  };
  Object.defineProperty(window, '__SNOW_GLOBE__', { value: debug, configurable: true });

  // Первый кадр и запуск цикла.
  rafId = window.requestAnimationFrame(frame);
}

boot().catch(showFallback);
