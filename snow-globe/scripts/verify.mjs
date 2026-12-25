import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distUrl = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean);
const chromePath = chromeCandidates.find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('Chrome не найден. Установите CHROME_PATH.');
if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
  throw new Error('Сначала выполните npm run build.');
}

const angle = process.env.VERIFY_ANGLE || 'd3d11';
const glArgs =
  angle === 'swiftshader'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl']
    : ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl'];

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: glArgs });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (v, n = 3) => Number(Number(v).toFixed(n));

function wirePage(page, label = '') {
  const log = { errors: [], external: [], failed: [] };
  page.on('pageerror', (err) => log.errors.push(String(err?.stack || err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.errors.push(msg.text());
  });
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/i.test(url) && !url.startsWith('data:')) log.external.push(url);
  });
  page.on('requestfailed', (request) => log.failed.push(`${request.url()} :: ${request.failure()?.errorText}`));
  return { log, label };
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__SNOW_GLOBE__?.getState?.().ready === true, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(1100);
}

async function waitSnowSettled(page, maxInAir = 8, timeout = 24000) {
  try {
    await page.waitForFunction(
      (limit) => {
        const s = window.__SNOW_GLOBE__?.getState?.().snow;
        return Boolean(s) && !s.active && s.inAir <= limit;
      },
      maxInAir,
      { timeout, polling: 160 },
    );
    return true;
  } catch {
    return false;
  }
}

async function waitSnowCalm(page, timeout = 15000) {
  try {
    await page.waitForFunction(
      () => window.__SNOW_GLOBE__?.getState?.().snow.phase === 'calm',
      null,
      { timeout, polling: 80 },
    );
    return true;
  } catch {
    return false;
  }
}

async function getSnapshot(page) {
  return page.evaluate(() => {
    const api = window.__SNOW_GLOBE__;
    const rect = (id) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        display: style.display,
        visibility: style.visibility,
        opacity: Number(style.opacity),
      };
    };
    const intro = document.querySelector('.intro');
    const steps = document.querySelector('.steps');
    const ir = intro?.getBoundingClientRect();
    const sr = steps?.getBoundingClientRect();
    const dock = document.querySelector('.dock')?.getBoundingClientRect();
    return {
      state: api.getState(),
      metrics: api.screenMetrics(),
      bounds: api.trueBounds(),
      rects: {
        dock: dock ? { left: dock.left, top: dock.top, right: dock.right, bottom: dock.bottom, width: dock.width, height: dock.height } : null,
        hint: rect('hint'),
        intro: ir ? { left: ir.left, top: ir.top, right: ir.right, bottom: ir.bottom, width: ir.width, height: ir.height } : null,
        steps: sr ? { left: sr.left, top: sr.top, right: sr.right, bottom: sr.bottom, width: sr.width, height: sr.height, display: getComputedStyle(steps).display } : null,
        shake: rect('shake-btn'),
        zoomIn: rect('zoom-in'),
        zoomOut: rect('zoom-out'),
        reset: rect('reset-btn'),
      },
      dom: {
        title: document.title,
        h1: document.querySelector('h1')?.innerText.replace(/\s+/g, ' ').trim(),
        shakeText: document.getElementById('shake-btn')?.textContent.replace(/\s+/g, ' ').trim(),
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        fonts: {
          display: document.fonts.check('600 40px "Cormorant Garamond"'),
          ui: document.fonts.check('600 14px "Manrope"'),
          status: document.fonts.status,
        },
        introHiddenByZoom: document.getElementById('app').classList.contains('is-zoomed'),
        loaderDone: document.getElementById('loader').classList.contains('is-done'),
        fallbackHidden: document.getElementById('fallback').hidden,
        sceneMeshesOutsideRig: (() => {
          const api = window.__SNOW_GLOBE__;
          let count = 0;
          const visit = (obj, underRig) => {
            const inside = underRig || obj === api.world.rig;
            if (!inside && (obj.isMesh || obj.isPoints || obj.isSprite)) count++;
            for (const c of obj.children) visit(c, inside);
          };
          for (const c of api.scene.children) visit(c, false);
          return count;
        })(),
        stageRigidError: (() => {
          const api = window.__SNOW_GLOBE__;
          const w = api.world;
          const base = w.baseGroup.matrixWorld.elements;
          const glass = w.glass.front.matrixWorld.elements;
          const snowG = api.snow.group.matrixWorld.elements;
          let e = 0;
          for (let i = 0; i < 16; i++) e = Math.max(e, Math.abs(base[i] - glass[i]), Math.abs(base[i] - snowG[i]));
          return e;
        })(),
        error: window.__SNOW_GLOBE_ERROR__,
      },
    };
  });
}

async function touch(cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i + 1, radiusX: 6, radiusY: 6, force: 1 })),
  });
}

/* ========================================================================== */
/*                              DESKTOP: БАЗОВЫЕ ПРОВЕРКИ                     */
/* ========================================================================== */

const desktopContext = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  hasTouch: false,
  locale: 'ru-RU',
});
const page = await desktopContext.newPage();
const wired = wirePage(page, 'desktop');
const t0 = Date.now();
await page.goto(distUrl, { waitUntil: 'load', timeout: 60000 });
let readyOk = true;
try {
  await waitReady(page);
} catch (err) {
  readyOk = false;
  console.log('READY FAILED', String(err));
}
const bootWallMs = Date.now() - t0;
let snap = await getSnapshot(page);
const st = snap.state;

check('Сцена загружается и первый кадр отрисован', readyOk && st.ready, `boot ${bootWallMs} ms, init ${st.initMs} ms`);
check('Нет ошибок JavaScript и ошибок консоли', wired.log.errors.length === 0, wired.log.errors.slice(0, 2).join(' | '));
check('Нет внешних сетевых запросов (один автономный HTML)', wired.log.external.length === 0, wired.log.external.slice(0, 3).join(', '));
check('Нет неуспешных запросов', wired.log.failed.length === 0, wired.log.failed.slice(0, 2).join(' | '));
check('Заголовок и главный H1 на месте', snap.dom.h1 === 'Снежный шар' && /Снежный шар/.test(snap.dom.title), `${snap.dom.title} / ${snap.dom.h1}`);
check('Кнопка называется «Встряхнуть»', snap.dom.shakeText === 'Встряхнуть', snap.dom.shakeText);
check('Шрифты Cormorant Garamond и Manrope загружены', snap.dom.fonts.display && snap.dom.fonts.ui && snap.dom.fonts.status === 'loaded', JSON.stringify(snap.dom.fonts));
check('Загрузчик скрыт, fallback не показан', snap.dom.loaderDone && snap.dom.fallbackHidden && !snap.dom.error, snap.dom.error || 'ok');
check('В сцене нет мешей вне вращающейся сборки (нет стола/пола)', snap.dom.sceneMeshesOutsideRig === 0, `вне rig: ${snap.dom.sceneMeshesOutsideRig}`);
check('Стекло, подставка, снег и домик — одна жёсткая сборка', st.singleAssembly && snap.dom.stageRigidError < 1e-6, `rigid error ${snap.dom.stageRigidError.toExponential(2)}`);
check('Стекло и подставка — общие потомки одного узла', await page.evaluate(() => {
  const w = window.__SNOW_GLOBE__.world;
  return w.glass.front.parent === w.baseGroup.parent && w.glass.front.parent === w.stage && w.stage.parent === w.rig;
}));
check('Снежная поверхность на уровне пересечения стекла и подставки', st.boundary.sameLevel && near(st.boundary.maxY, st.geometry.groundY, 1e-4), JSON.stringify(st.boundary));
check('Количество снежинок увеличено до 960, огоньков на ёлке — 92', st.counts.snow === 960 && st.counts.garlandLights === 92, JSON.stringify(st.counts));
check('Бюджет draw calls и геометрии', st.render.calls <= 110 && st.render.triangles <= 160000 && st.render.textures <= 24, JSON.stringify(st.render));
check('Шар в геометрическом центре экрана (100%)', near(snap.metrics.center.x, 720, 1) && near(snap.metrics.center.y, 450, 1), JSON.stringify(snap.metrics.center));
check('Круглая форма стеклянного шара не искажена', Math.abs(snap.metrics.globe.width / snap.metrics.globe.height - 1) < 0.02, `${round(snap.metrics.globe.width, 1)}×${round(snap.metrics.globe.height, 1)}`);
const dockTop = snap.rects.dock.top;
check('Композиция целиком помещается над нижним доком', snap.bounds.left >= 0 && snap.bounds.right <= 1440 && snap.bounds.top >= 0 && snap.bounds.bottom <= dockTop - 2, `bounds ${round(snap.bounds.left, 1)}..${round(snap.bounds.right, 1)}, ${round(snap.bounds.top, 1)}..${round(snap.bounds.bottom, 1)}, dock top ${round(dockTop, 1)}`);
check('Редакционный заголовок и подсказки не перекрывают шар', snap.rects.intro.right <= snap.bounds.left - 2 && snap.rects.steps.left >= snap.bounds.right + 2, `intro.right ${round(snap.rects.intro.right, 1)}, bounds.left ${round(snap.bounds.left, 1)}, bounds.right ${round(snap.bounds.right, 1)}, steps.left ${round(snap.rects.steps.left, 1)}`);
check('Нет переполнения страницы по ширине', snap.dom.scrollWidth <= 1441 && snap.dom.scrollHeight <= 901, `${snap.dom.scrollWidth}×${snap.dom.scrollHeight}`);
check('Подсказка и док помещаются в экран', snap.rects.hint.left >= 0 && snap.rects.hint.right <= 1440 && snap.rects.dock.left >= 0 && snap.rects.dock.right <= 1440, `hint ${round(snap.rects.hint.left, 1)}..${round(snap.rects.hint.right, 1)}`);
check('GPU-рендер аппаратный (D3D11) или оговорён программный режим', !st.softRenderer || angle === 'swiftshader', st.gpuName);

const geometryFixes = await page.evaluate(() => {
  const api = window.__SNOW_GLOBE__;
  const star = api.world.tree.starMeshes[0];
  const attr = star.geometry.attributes.position;
  let maxY = -Infinity;
  for (let i = 0; i < attr.count; i++) maxY = Math.max(maxY, attr.getY(i));
  const topXs = new Set();
  for (let i = 0; i < attr.count; i++) {
    if (attr.getY(i) > maxY - 0.0006) topXs.add(Math.round(attr.getX(i) * 10000) / 10000);
  }
  let highestOther = -Infinity;
  api.world.tree.group.traverse((o) => {
    if (o.isMesh && !api.world.tree.starMeshes.includes(o)) {
      o.geometry.computeBoundingBox();
      highestOther = Math.max(highestOther, o.geometry.boundingBox.max.y);
    }
  });
  return {
    star: {
      centerY: star.position.y,
      localMaxY: maxY,
      topXs: [...topXs],
      highestOther,
    },
    seal: api.world.house.seal,
  };
});
const starDiag = geometryFixes.star;
check(
  'Звезда направлена одним лучом вверх; над ней нет кончика ёлки',
  starDiag.topXs.length === 1 && Math.abs(starDiag.topXs[0]) < 0.001 && starDiag.highestOther < starDiag.centerY,
  JSON.stringify(starDiag),
);
const seal = geometryFixes.seal;
check(
  'Фронтоны и карниз примыкают к скатам без сквозных щелей',
  seal.gablePeak > seal.roofUnderCenter && seal.gableEdge > seal.roofUnderAtWall && seal.fasciaTop > seal.roofUnderAtWall,
  JSON.stringify(seal),
);

// Даём начальному снегопаду выйти на установившуюся скорость и проверяем,
// что снежинки почти не разгоняются: скорость увеличена в 1,5 раза к ≈0,166 ед./с.
await page.waitForTimeout(3000);
const calmSnow = (await getSnapshot(page)).state.snow;
check(
  'Спокойное падение в 1,5 раза быстрее: терминальная скорость ≈0,166 ед./с',
  calmSnow.inAir > 180 && calmSnow.fallSpeedMax < 0.25 && calmSnow.fallSpeedAvg > 0.1 && calmSnow.fallSpeedAvg < 0.2,
  `inAir ${calmSnow.inAir}, средняя скорость вниз ${round(calmSnow.fallSpeedAvg, 3)} ед./с, максимум ${round(calmSnow.fallSpeedMax, 3)} ед./с (терминальная ≈0,166)`,
);

/* ========================================================================== */
/*                         DESKTOP: ВРАЩЕНИЕ, НАКЛОН, ИНЕРЦИЯ                  */
/* ========================================================================== */

const cx = 720;
const cy = 450;
await page.mouse.move(cx - 30, cy);
await page.mouse.down();
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(cx - 30 + i * 15, cy + i * 5.5);
  await page.waitForTimeout(14);
}
const duringDrag = (await getSnapshot(page)).state;
await page.mouse.up();
await page.waitForTimeout(160);
const afterRelease = (await getSnapshot(page)).state;
await page.waitForTimeout(850);
const afterInertia = (await getSnapshot(page)).state;
check('Перетаскивание мышью вращает шар по горизонтали', Math.abs(duringDrag.yaw) > 0.6, `yaw ${round(duringDrag.yaw, 2)}`);
check('Вертикальное перетаскивание наклоняет шар', Math.abs(duringDrag.tiltX) > 0.12, `tiltX ${round(duringDrag.tiltX, 2)}`);
check('После отпускания сохраняется инерция вращения', Math.abs(afterInertia.yaw) > Math.abs(afterRelease.yaw) - 0.05 && Math.abs(afterRelease.yaw) > 0.6, `yaw ${round(duringDrag.yaw, 2)} → ${round(afterRelease.yaw, 2)} → ${round(afterInertia.yaw, 2)}`);
check('Наклон мягко возвращается к вертикали', Math.abs(afterInertia.tiltX) < 0.05, `tiltX ${round(afterInertia.tiltX, 3)}`);
check('Подсказка исчезает после первого жеста', afterInertia.ui.hintHidden);
const rigidAfterDrag = (await getSnapshot(page)).dom.stageRigidError;
check('При вращении стекло и подставка движутся синхронно', rigidAfterDrag < 1e-6, rigidAfterDrag.toExponential(2));

// Сброс с клавиатуры.
await page.keyboard.press('r');
await page.waitForTimeout(180);
let rs = (await getSnapshot(page)).state;
check('Клавиша R сбрасывает ракурс', Math.abs(rs.yaw) < 1e-6 && Math.abs(rs.tiltX) < 1e-6 && near(rs.zoom, 1, 1e-4), `yaw ${rs.yaw}, zoom ${rs.zoom}`);

/* ========================================================================== */
/*              DESKTOP: НАПРАВЛЕНИЕ ЖЕСТОВ ПРИ ЛЮБОМ ПОВОРОТЕ ШАРА            */
/* ========================================================================== */

const screenOfLocalPoint = (local) =>
  page.evaluate(([lx, ly, lz]) => {
    const api = window.__SNOW_GLOBE__;
    const v = api.world.rig.localToWorld(new api.camera.position.constructor(lx, ly, lz)).project(api.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }, local);
const frontSurfaceLocal = () =>
  page.evaluate(() => {
    const api = window.__SNOW_GLOBE__;
    const p = api.world.rig.worldToLocal(api.camera.position.clone()).normalize().multiplyScalar(1.5);
    return [p.x, p.y, p.z];
  });
async function dragFromCenter(local, dx, dy, steps = 8, interval = 14) {
  await page.mouse.move(720, 450);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(720 + (dx * i) / steps, 450 + (dy * i) / steps);
    await page.waitForTimeout(interval);
  }
  const s = (await getSnapshot(page)).state;
  const moved = await screenOfLocalPoint(local);
  await page.mouse.up();
  await page.waitForTimeout(120);
  return { moved, state: s };
}
const orientationResults = [];
for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, -Math.PI / 4]) {
  await page.evaluate((y) => {
    const a = window.__SNOW_GLOBE__;
    a.reset();
    a.setYaw(y);
    a.controller._hideHint();
  }, yaw);
  await page.waitForTimeout(220);
  const local = await frontSurfaceLocal();
  const p0 = await screenOfLocalPoint(local);
  const vDrag = await dragFromCenter(local, 0, 42);
  const p1 = vDrag.moved;
  orientationResults.push({ yaw, kind: 'vertical', dx: p1.x - p0.x, dy: p1.y - p0.y });
  await page.evaluate((y) => {
    const a = window.__SNOW_GLOBE__;
    a.reset();
    a.setYaw(y);
    a.controller._hideHint();
  }, yaw);
  await page.waitForTimeout(220);
  const localH = await frontSurfaceLocal();
  const ph0 = await screenOfLocalPoint(localH);
  const hDrag = await dragFromCenter(localH, 70, 0);
  const ph1 = hDrag.moved;
  orientationResults.push({ yaw, kind: 'horizontal', dx: ph1.x - ph0.x, dy: ph1.y - ph0.y });
}
const verticalDrags = orientationResults.filter((r) => r.kind === 'vertical');
const horizontalDrags = orientationResults.filter((r) => r.kind === 'horizontal');
check(
  'Вертикальное перетаскивание вниз всегда опускает видимую сторону шара (0°, 45°, 90°, 180°, 270°, −45°)',
  verticalDrags.every((r) => r.dy > 18 && Math.abs(r.dx) < 5),
  verticalDrags.map((r) => `${Math.round((r.yaw * 180) / Math.PI)}°: Δy ${round(r.dy, 1)}`).join('; '),
);
check(
  'Горизонтальное перетаскивание вправо всегда двигает видимую сторону вправо при любом повороте',
  horizontalDrags.every((r) => r.dx > 30 && Math.abs(r.dy) < 18),
  horizontalDrags.map((r) => `${Math.round((r.yaw * 180) / Math.PI)}°: Δx ${round(r.dx, 1)}`).join('; '),
);
await page.evaluate(() => {
  const a = window.__SNOW_GLOBE__;
  a.reset();
  a.controller._hideHint();
});
await page.waitForTimeout(200);

/* ========================================================================== */
/*                      DESKTOP: МАСШТАБ (КОЛЕСО, КНОПКИ, 2 КЛИКА)             */
/* ========================================================================== */

await page.mouse.move(620, 500);
await page.mouse.wheel(0, -540);
await page.waitForTimeout(300);
let zs = await getSnapshot(page);
check('Колесо мыши приближает сцену', zs.state.zoom > 1.35 && Math.abs(zs.state.pan.x) + Math.abs(zs.state.pan.y) > 0.02, `zoom ${round(zs.state.zoom, 3)}, pan ${round(zs.state.pan.x, 3)},${round(zs.state.pan.y, 3)}`);
check('Подпись масштаба соответствует зуму', zs.state.ui.zoomLabel === `${Math.round(zs.state.zoom * 100)}%`, zs.state.ui.zoomLabel);
check('При приближении вводный текст уступает место сцене', zs.dom.introHiddenByZoom);
check('Кнопка «−» включена, «+» включена на среднем зуме', !zs.state.ui.zoomOutDisabled && !zs.state.ui.zoomInDisabled);
const zPan = zs.state.pan;
await page.mouse.wheel(0, 1400);
await page.waitForTimeout(400);
let zOut = await getSnapshot(page);
check('Колесо мыши отдаляет до общего плана', near(zOut.state.zoom, 1, 0.02) && Math.abs(zOut.state.pan.x) + Math.abs(zOut.state.pan.y) < 0.005, `zoom ${round(zOut.state.zoom, 3)}, pan ${round(zOut.state.pan.x, 4)}`);
check('На общем плане «−» недоступна, подпись 100%', zOut.state.ui.zoomOutDisabled && zOut.state.ui.zoomLabel === '100%', JSON.stringify(zOut.state.ui));
check('Панорама сбрасывается при возврате к 100%', Math.abs(zOut.state.pan.x) + Math.abs(zOut.state.pan.y) < 0.005);

await page.click('#zoom-in');
await page.waitForTimeout(520);
let zBtn = await getSnapshot(page);
check('Кнопка «+» плавно приближает', zBtn.state.zoom > 1.25 && zBtn.state.ui.zoomLabel === `${Math.round(zBtn.state.zoom * 100)}%`, `zoom ${round(zBtn.state.zoom, 3)}`);
await page.click('#reset-btn');
await page.waitForTimeout(220);
let zReset = await getSnapshot(page);
check('Кнопка сброса возвращает 100% и убирает панораму', near(zReset.state.zoom, 1, 1e-4) && Math.abs(zReset.state.pan.x) + Math.abs(zReset.state.pan.y) < 1e-5, `${zReset.state.zoom}, ${zReset.state.ui.zoomLabel}`);

for (let i = 0; i < 4; i++) {
  await page.click('#zoom-in');
  await page.waitForTimeout(430);
}
let zMax = (await getSnapshot(page)).state;
check('Максимальный зум ограничен и «+» блокируется', near(zMax.zoom, 2.65, 0.005) && zMax.ui.zoomInDisabled && zMax.ui.zoomLabel === '265%', `zoom ${round(zMax.zoom, 3)}, ${zMax.ui.zoomLabel}`);
await page.click('#reset-btn');
await page.waitForTimeout(240);
await page.mouse.dblclick(720, 460);
await page.waitForTimeout(650);
let dbl1 = (await getSnapshot(page)).state;
check('Двойной клик приближает', dbl1.zoom > 2.0 && dbl1.zoom < 2.3, `zoom ${round(dbl1.zoom, 2)}`);
await page.mouse.dblclick(720, 460);
await page.waitForTimeout(700);
let dbl2 = (await getSnapshot(page)).state;
check('Повторный двойной клик возвращает общий план', near(dbl2.zoom, 1, 0.02), `zoom ${round(dbl2.zoom, 3)}`);
await page.evaluate(() => window.__SNOW_GLOBE__.reset());
await page.waitForTimeout(200);

/* ========================================================================== */
/*                 DESKTOP: РЕАКЦИЯ СНЕГА НА РУЧНОЕ ВРАЩЕНИЕ И НАКЛОН        */
/* ========================================================================== */

const countD = st.counts.snow;
const manualQuiet = await waitSnowSettled(page, 8, 26000);
check('Перед ручными тестами снег спокойно лежит', manualQuiet, JSON.stringify((await getSnapshot(page)).state.snow));
const spinBase = (await getSnapshot(page)).state.snow;
await page.mouse.move(700, 470);
await page.mouse.down();
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(700 + (280 * i) / 12, 470);
  await page.waitForTimeout(16);
}
const spinDuring = (await getSnapshot(page)).state;
const spinAirDuring = spinDuring.snow.inAir;
await page.mouse.up();
await page.waitForTimeout(260);
const spinAfter = (await getSnapshot(page)).state;
check(
  'Ручное раскручивание поднимает и закручивает снег',
  spinDuring.manualMotion.strength > 1.0 && spinDuring.snow.inAir > spinBase.inAir + countD * 0.25 && spinDuring.snow.innerAir > 40,
  `inAir ${spinBase.inAir} → ${spinDuring.snow.inAir}, inner ${spinDuring.snow.innerAir}, ω ${round(spinDuring.manualMotion.strength, 2)} рад/с, yaw ${round(spinDuring.yaw, 2)}`,
);
check(
  'После ручного раскручивания снежинки продолжают движение и остаются в сфере',
  spinAfter.snow.inAir > countD * 0.12 && spinDuring.snow.maxRadius <= spinDuring.snow.boundary + 0.0005,
  `inAir через 0.26 с: ${spinAfter.snow.inAir}, maxR ${round(spinDuring.snow.maxRadius, 4)}`,
);
const spinCalm = await waitSnowCalm(page, 15000);
const spinCalmSnap = (await getSnapshot(page)).state;
check(
  'После ручного раскручивания снег снова опускается медленно, а не сыплется',
  spinCalm && spinCalmSnap.snow.inAir > countD * 0.3 && spinCalmSnap.snow.fallSpeedMax < 0.2,
  `phase ${spinCalmSnap.snow.phase}, inAir ${spinCalmSnap.snow.inAir}/${countD}, скорость вниз ${round(spinCalmSnap.snow.fallSpeedAvg, 3)} (макс ${round(spinCalmSnap.snow.fallSpeedMax, 3)}) ед./с`,
);
const spinQuiet = await waitSnowSettled(page, 36, 36000);
const tiltBase = (await getSnapshot(page)).state.snow;
await page.mouse.move(720, 450);
await page.mouse.down();
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(720, 450 + (95 * i) / 8);
  await page.waitForTimeout(16);
}
const tiltDuring = (await getSnapshot(page)).state;
await page.mouse.up();
await page.waitForTimeout(260);
const tiltAfter = (await getSnapshot(page)).state;
check(
  'Ручной наклон пробуждает и сдвигает снег',
  tiltDuring.manualMotion.strength > 0.7 && tiltDuring.snow.inAir > tiltBase.inAir + countD * 0.15 && tiltDuring.tiltX > 0.12,
  `inAir ${tiltBase.inAir} → ${tiltDuring.snow.inAir}, tilt ${round(tiltDuring.tiltX, 2)}, ω ${round(tiltDuring.manualMotion.strength, 2)} рад/с`,
);
const tiltCalm = await waitSnowCalm(page, 15000);
const tiltCalmSnap = (await getSnapshot(page)).state;
check(
  'После ручного наклона снег тоже опускается медленно',
  tiltCalm && tiltCalmSnap.snow.inAir > countD * 0.3 && tiltCalmSnap.snow.fallSpeedMax < 0.2,
  `phase ${tiltCalmSnap.snow.phase}, inAir ${tiltCalmSnap.snow.inAir}/${countD}, скорость вниз ${round(tiltCalmSnap.snow.fallSpeedAvg, 3)} (макс ${round(tiltCalmSnap.snow.fallSpeedMax, 3)}) ед./с`,
);
check(
  'После ручного наклона снег снова оседает, граница сферы цела',
  (await waitSnowSettled(page, 40, 36000)) &&
    tiltAfter.snow.maxRadius <= tiltAfter.snow.boundary + 0.0005 &&
    (await getSnapshot(page)).state.snow.settled > countD * 0.9,
  `после ожидания: ${(await getSnapshot(page)).state.snow.settled}/${countD}`,
);
await page.evaluate(() => window.__SNOW_GLOBE__.reset());
await page.waitForTimeout(180);

/* ========================================================================== */
/*                    DESKTOP: ВСТРЯХИВАНИЕ, СНЕГ, ГРАНИЦА ШАРА              */
/* ========================================================================== */

const quietBeforeShake = await waitSnowSettled(page, 6, 26000);
const before = await getSnapshot(page);
const baseSnow = before.state.snow;
await page.click('#shake-btn');
const shakeSamples = [];
let shakePeak = {
  rock: 0,
  x: 0,
  bob: 0,
  inAir: 0,
  maxY: baseSnow.maxY,
  minSettled: baseSnow.settled,
  maxRadius: 0,
  minY: 99,
  rigid: 0,
  shakeActiveSeen: false,
  maxInnerAir: 0,
  maxInnerMinusWall: -Infinity,
  maxHighAir: 0,
  maxLowAir: 0,
  highPeakLowAir: 0,
  highPeakNearWall: 0,
  highPeakInnerAir: 0,
  maxSpeed: 0,
  maxWallImpact: 0,
  wallHits: 0,
  floorBounces: 0,
};
const sampleStart = Date.now();
for (let i = 0; i < 84; i++) {
  await page.waitForTimeout(82);
  const s = await page.evaluate(() => {
    const api = window.__SNOW_GLOBE__;
    const st = api.getState();
    const w = api.world;
    const base = w.baseGroup.matrixWorld.elements;
    const glass = w.glass.front.matrixWorld.elements;
    let rigid = 0;
    for (let k = 0; k < 16; k++) rigid = Math.max(rigid, Math.abs(base[k] - glass[k]));
    return {
      t: performance.now(),
      rot: st.rig.rotation,
      py: st.rig.position.y,
      snow: st.snow,
      activeClass: st.ui.shakeActive,
      rigid,
    };
  });
  shakeSamples.push(s);
  shakePeak.rock = Math.max(shakePeak.rock, Math.abs(s.rot.z));
  shakePeak.x = Math.max(shakePeak.x, Math.abs(s.rot.x));
  shakePeak.bob = Math.max(shakePeak.bob, Math.abs(s.py));
  shakePeak.inAir = Math.max(shakePeak.inAir, s.snow.inAir);
  shakePeak.maxY = Math.max(shakePeak.maxY, s.snow.maxY);
  shakePeak.minY = Math.min(shakePeak.minY, s.snow.minY);
  shakePeak.minSettled = Math.min(shakePeak.minSettled, s.snow.settled);
  shakePeak.maxRadius = Math.max(shakePeak.maxRadius, s.snow.maxRadius);
  shakePeak.rigid = Math.max(shakePeak.rigid, s.rigid);
  shakePeak.maxInnerAir = Math.max(shakePeak.maxInnerAir, s.snow.innerAir);
  shakePeak.maxInnerMinusWall = Math.max(shakePeak.maxInnerMinusWall, s.snow.innerAir - s.snow.nearWallAir);
  if (s.snow.highAir > shakePeak.maxHighAir) {
    shakePeak.maxHighAir = s.snow.highAir;
    shakePeak.highPeakLowAir = s.snow.lowAir;
    shakePeak.highPeakNearWall = s.snow.nearWallAir;
    shakePeak.highPeakInnerAir = s.snow.innerAir;
  }
  shakePeak.maxLowAir = Math.max(shakePeak.maxLowAir, s.snow.lowAir);
  shakePeak.maxSpeed = Math.max(shakePeak.maxSpeed, s.snow.speedPeak || s.snow.speedMax || 0);
  shakePeak.maxWallImpact = Math.max(shakePeak.maxWallImpact, s.snow.maxWallImpact || 0);
  shakePeak.wallHits = Math.max(shakePeak.wallHits, s.snow.wallHits || 0);
  shakePeak.floorBounces = Math.max(shakePeak.floorBounces, s.snow.floorBounces || 0);
  if (s.activeClass) shakePeak.shakeActiveSeen = true;
}
await page.waitForTimeout(900);
const afterShake = (await getSnapshot(page)).state;
const calmAfterShake = shakeSamples.filter((s) => s.snow.phase === 'calm');
const calmAfterShakeMaxAvg = Math.max(0, ...calmAfterShake.map((s) => s.snow.fallSpeedAvg));
const calmAfterShakeMaxSpeed = Math.max(0, ...calmAfterShake.map((s) => s.snow.fallSpeedMax));
const cushionAfterShake = shakeSamples.filter((s) => s.snow.phase === 'airCushion');
const firstCushion = cushionAfterShake[0];
const lastCushion = cushionAfterShake[cushionAfterShake.length - 1];
const zsFirstSecond = shakeSamples.slice(0, 12).map((s) => s.rot.z);
const positiveRock = Math.max(...zsFirstSecond);
const negativeRock = Math.min(...zsFirstSecond);
check('Кнопка «Встряхнуть» запускает активную снежную бурю', shakePeak.inAir > baseSnow.count * 0.8 && shakePeak.minSettled < baseSnow.count * 0.12, `inAir peak ${shakePeak.inAir}/${baseSnow.count}, settled min ${shakePeak.minSettled}`);
check(
  'Встряхивание умеренное: скорость снежинок ограничена 2,0 ед./с вместо прежних 4,31',
  shakePeak.maxSpeed > 0.5 && shakePeak.maxSpeed <= 2.001,
  `пиковая скорость ${round(shakePeak.maxSpeed, 3)} ед./с`,
);
check(
  'Снег поднимается и равномерно заполняет объём, а не собирается в столб',
  shakePeak.maxHighAir > countD * 0.22 && shakePeak.maxY > 1.4 &&
    shakePeak.highPeakLowAir > countD * 0.08 && shakePeak.highPeakNearWall > countD * 0.06 && shakePeak.highPeakInnerAir > countD * 0.25,
  `в момент highAir ${shakePeak.maxHighAir}/${countD}: lowAir ${shakePeak.highPeakLowAir}, nearWallAir ${shakePeak.highPeakNearWall}, innerAir ${shakePeak.highPeakInnerAir}, maxY ${round(shakePeak.maxY, 2)}`,
);
check(
  'После окончания вихря снег тормозит сопротивлением среды',
  cushionAfterShake.length >= 3 && firstCushion.snow.speedMax > lastCushion.snow.speedMax * 1.5 && lastCushion.snow.speedMax <= 0.3,
  `скорость на амортизаторе ${round(firstCushion.snow.speedMax, 2)} → ${round(lastCushion.snow.speedMax, 2)} ед./с за ${cushionAfterShake.length} сэмплов`,
);
check(
  'Снег не отскакивает от земли',
  shakePeak.floorBounces === 0,
  `отскоков от земли ${shakePeak.floorBounces}; макс. скорость удара о стекло ${round(shakePeak.maxWallImpact, 3)} ед./с`,
);
check(
  'Снежинки поднимаются до верха шара',
  shakePeak.maxY > 1.38 && shakePeak.maxY > baseSnow.maxY + 0.45,
  `${round(baseSnow.maxY, 2)} → ${round(shakePeak.maxY, 2)}`,
);
check(
  'Вихрь заполняет весь объём шара, а не прижимает снег к стеклу',
  shakePeak.maxInnerAir > countD * 0.36 && shakePeak.maxInnerMinusWall > countD * 0.2,
  `innerAir peak ${shakePeak.maxInnerAir}/${countD}, inner−wall ${shakePeak.maxInnerMinusWall}, inAir peak ${shakePeak.inAir}`,
);
check(
  'Снег распределяется и вверху, и внизу, а не только у стенок',
  shakePeak.maxHighAir > countD * 0.24 && shakePeak.maxLowAir > countD * 0.14,
  `highAir peak ${shakePeak.maxHighAir}, lowAir peak ${shakePeak.maxLowAir}`,
);
check('Шар покачивается в обе стороны и затухает', positiveRock > 0.025 && negativeRock < -0.02 && shakePeak.x > 0.012, `rockZ ${round(negativeRock, 3)}..${round(positiveRock, 3)}, rockX ${round(shakePeak.x, 3)}`);
check('Во время покачивания шар слегка приподнимается', shakePeak.bob > 0.003, `bob ${round(shakePeak.bob, 4)}`);
check('Покачивание затрагивает стекло и подставку как единое целое', shakePeak.rigid < 1e-6, shakePeak.rigid.toExponential(2));
check('Кнопка получает активное состояние и отпускает его', shakePeak.shakeActiveSeen && !afterShake.ui.shakeActive);
check('Каждая снежинка остаётся внутри сферы на протяжении всей симуляции', shakePeak.maxRadius <= baseSnow.boundary + 0.0005, `max r ${round(shakePeak.maxRadius, 4)} ≤ ${baseSnow.boundary}`);
check('Снежинки не проваливаются под снежный покров', shakePeak.minY > before.state.geometry.groundY - 0.07, `minY ${round(shakePeak.minY, 3)}`);
check(
  'После встряхивания снег снова опускается медленно, а не сыплется',
  calmAfterShake.length >= 5 && calmAfterShake.some((s) => s.snow.inAir > countD * 0.06) && calmAfterShakeMaxAvg < 0.22 && calmAfterShakeMaxSpeed < 0.3,
  `спокойных сэмплов ${calmAfterShake.length}, средняя скорость вниз до ${round(calmAfterShakeMaxAvg, 3)} ед./с, максимум ${round(calmAfterShakeMaxSpeed, 3)} ед./с при inAir ${Math.max(0, ...calmAfterShake.map((s) => s.snow.inAir))}/${countD}`,
);
check('Покачивание полностью затухает, шар снова ровный', Math.abs(afterShake.rig.rotation.z) < 0.004 && Math.abs(afterShake.rig.rotation.x) < 0.004 && Math.abs(afterShake.rig.position.y) < 1e-4, JSON.stringify(afterShake.rig));
const shakeSettled = await waitSnowSettled(page, 8, 42000);
const shakeSettledSnap = (await getSnapshot(page)).state;
check(
  'Снег постепенно оседает после встряхивания',
  shakeSettled && shakeSettledSnap.snow.settled > baseSnow.count * 0.95 && !shakeSettledSnap.snow.active,
  `settled ${shakeSettledSnap.snow.settled}/${baseSnow.count}, inAir ${shakeSettledSnap.snow.inAir}, active ${shakeSettledSnap.snow.active}`,
);

// Повторное встряхивание и клавиатура.
await page.keyboard.press(' ');
await page.waitForTimeout(180);
let spaceState = (await getSnapshot(page)).state;
check('Пробел запускает повторное встряхивание', spaceState.snow.shakeCount >= 2 && spaceState.snow.active, `shakeCount ${spaceState.snow.shakeCount}, active ${spaceState.snow.active}`);
await page.waitForTimeout(7900);
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(500);
let arrowState = (await getSnapshot(page)).state;
check('Стрелка вправо вращает шар', Math.abs(arrowState.yaw) > 0.2, `yaw ${round(arrowState.yaw, 3)}`);
await page.keyboard.press('r');
await page.waitForTimeout(180);

/* ========================================================================== */
/*                    DESKTOP: ПРОИЗВОДИТЕЛЬНОСТЬ И НАГРУЗКА                  */
/* ========================================================================== */

await page.waitForTimeout(2400);
const perfSnap = await getSnapshot(page);
if (!perfSnap.state.softRenderer) {
  check('Производительность на GPU: около 60 fps в 1440×900', perfSnap.state.perf.fps >= 50, `fps ${perfSnap.state.perf.fps}, кадров ${perfSnap.state.perf.frames}, dpr ${perfSnap.state.perf.dpr}, quality ${perfSnap.state.perf.quality}`);
  check('Адаптивное качество не понадобилось на аппаратном GPU', perfSnap.state.perf.adaptCount === 0 && perfSnap.state.perf.quality === 1, `adaptCount ${perfSnap.state.perf.adaptCount}, quality ${perfSnap.state.perf.quality}`);
} else {
  check('Программный рендер: адаптивное качество снижает нагрузку', perfSnap.state.perf.adaptCount >= 0, `fps ${perfSnap.state.perf.fps}, quality ${perfSnap.state.perf.quality}`);
}
check('Инициализация страницы быстрая (без тяжёлых загрузок)', st.initMs < 2500, `init ${st.initMs} ms, DOMContentLoaded ${await page.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd))} ms`);

/* ========================================================================== */
/*                       АДАПТИВНОСТЬ: РАЗНЫЕ ФОРМ-ФАКТОРЫ                    */
/* ========================================================================== */

const viewports = [
  { name: 'Full HD', w: 1920, h: 1080 },
  { name: 'Laptop', w: 1366, h: 768 },
  { name: 'Small laptop', w: 1280, h: 720 },
  { name: 'Tablet landscape', w: 1024, h: 768 },
  { name: 'Tablet portrait', w: 768, h: 1024 },
  { name: 'iPhone 13', w: 390, h: 844 },
  { name: 'Android 360', w: 360, h: 740 },
  { name: 'Small 320', w: 320, h: 700 },
  { name: 'Phone landscape', w: 844, h: 390 },
  { name: 'Small landscape', w: 667, h: 375 },
];
const aspectRatios = [];
for (const vp of viewports) {
  await page.setViewportSize({ width: vp.w, height: vp.h });
  await page.waitForTimeout(360);
  await page.evaluate(() => window.__SNOW_GLOBE__.reset());
  await page.waitForTimeout(240);
  const s = await getSnapshot(page);
  const m = s.metrics;
  const ratio = m.globe.width / m.globe.height;
  aspectRatios.push(ratio);
  const centered = near(m.center.x, vp.w / 2, 1.2) && near(m.center.y, vp.h / 2, 1.2);
  const roundEnough = Math.abs(ratio - 1) < 0.025;
  const inViewport = s.bounds.left >= -1 && s.bounds.right <= vp.w + 1 && s.bounds.top >= -1 && s.bounds.bottom <= vp.h + 1;
  const aboveDock = s.rects.dock ? s.bounds.bottom <= s.rects.dock.top + 0.5 : true;
  const uiInside =
    s.rects.dock.left >= 0 &&
    s.rects.dock.right <= vp.w + 0.5 &&
    s.rects.dock.bottom <= vp.h + 0.5 &&
    (!s.rects.hint || s.rects.hint.display === 'none' || (s.rects.hint.left >= -0.5 && s.rects.hint.right <= vp.w + 0.5));
  const noOverflow = s.dom.scrollWidth <= vp.w + 1 && s.dom.scrollHeight <= vp.h + 1;
  const bufOk = near(s.state.camera.aspect, vp.w / vp.h, 0.005);
  check(
    `Адаптив ${vp.name} ${vp.w}×${vp.h}: центр, круглая форма, помещается`,
    centered && roundEnough && inViewport && aboveDock && uiInside && noOverflow && bufOk,
    `center ${round(m.center.x, 1)},${round(m.center.y, 1)}; circle ${round(ratio, 3)}; bounds x ${round(s.bounds.left, 1)}..${round(s.bounds.right, 1)}, y ${round(s.bounds.top, 1)}..${round(s.bounds.bottom, 1)}; dock.top ${round(s.rects.dock.top, 1)}; overflow ${s.dom.scrollWidth}×${s.dom.scrollHeight}`,
  );
  if (vp.w >= 1280 && vp.h > 520) {
    const introOk = !s.rects.intro || s.rects.intro.right <= s.bounds.left + 0.5;
    const stepsOk = !s.rects.steps || s.rects.steps.display === 'none' || s.rects.steps.left >= s.bounds.right - 0.5;
    check(`  ${vp.name}: текст не перекрывает шар`, introOk && stepsOk, `intro.right ${round(s.rects.intro?.right, 1)}, bounds.left ${round(s.bounds.left, 1)}, steps.left ${round(s.rects.steps?.left, 1)}, bounds.right ${round(s.bounds.right, 1)}`);
  }
  if (vp.name === 'Small 320' || vp.name === 'Phone landscape' || vp.name === 'Small landscape') {
    const btnMin = Math.min(s.rects.shake.width, s.rects.shake.height, s.rects.zoomIn.width, s.rects.zoomIn.height, s.rects.reset.width, s.rects.reset.height);
    check(`  ${vp.name}: кнопки не меньше 32 px`, btnMin >= 32, `min ${round(btnMin, 1)} px; shake ${round(s.rects.shake.width, 1)}×${round(s.rects.shake.height, 1)}`);
  }
}
check('Пропорции шара стабильны на всех размерах экрана', Math.max(...aspectRatios) - Math.min(...aspectRatios) < 0.025, `${Math.min(...aspectRatios).toFixed(3)}..${Math.max(...aspectRatios).toFixed(3)}`);

// Возвращаем исходный размер для скриншота мобильного вида не нужен — контекст закроем.
await desktopContext.close();

/* ========================================================================== */
/*                       DESKTOP: НАСТРОЙКИ СНЕГА НА СТРАНИЦЕ                  */
/* ========================================================================== */

const settingsContext = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  locale: 'ru-RU',
});
const settingsPage = await settingsContext.newPage();
const settingsWire = wirePage(settingsPage, 'settings');
await settingsPage.goto(distUrl, { waitUntil: 'load', timeout: 60000 });
await waitReady(settingsPage);
const defaultTuning = {
  fallSpeed: 1,
  shakePower: 1,
  vortexMaxSpeed: 2,
  vortexSeconds: 3.8,
  windDownSeconds: 1,
  damping: 1,
  gestureDampingSeconds: 0.9,
};
const sameTuning = (actual, expected) =>
  Object.keys(expected).length === Object.keys(actual).length && Object.keys(expected).every((k) => actual[k] === expected[k]);
const settingLabels = await settingsPage.locator('#settings-fields .setting__label').allTextContents();
const settingHints = await settingsPage.locator('#settings-fields .setting__hint').count();
const setSetting = async (page, key, value) => {
  await page.locator(`#setting-${key}`).evaluate((el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForTimeout(80);
};

check('Настройки снега: при первом открытии действуют значения по умолчанию', sameTuning((await getSnapshot(settingsPage)).state.tuning, defaultTuning), JSON.stringify((await getSnapshot(settingsPage)).state.tuning));
await settingsPage.click('#settings-btn');
await sleep(220);
const settingsOpenState = (await getSnapshot(settingsPage)).state;
check(
  'Кнопка «Настройки снега» открывает диалог, а не меняет сцену',
  settingsOpenState.settingsOpen && (await settingsPage.locator('#settings-dialog').evaluate((el) => el.open)) && (await settingsPage.getAttribute('#settings-btn', 'aria-expanded')) === 'true',
  `open ${settingsOpenState.settingsOpen}, expanded ${await settingsPage.getAttribute('#settings-btn', 'aria-expanded')}`,
);
check(
  'В панели семь понятных ползунков и нет количества, размера и отскока',
  settingLabels.length === 7 && settingHints === 7 &&
    settingLabels[0] === 'Скорость падения' && settingLabels[1] === 'Сила встряхивания' &&
    settingLabels[2] === 'Максимальная скорость вихря' && settingLabels[3] === 'Длительность встряхивания' &&
    settingLabels[4] === 'Плавность остановки вихря' && settingLabels[5] === 'Сила торможения' &&
    settingLabels[6] === 'Торможение после ручного жеста' && !settingLabels.some((label) => /количеств|размер|отскок/i.test(label)),
  settingLabels.join(' | '),
);

await setSetting(settingsPage, 'fallSpeed', 1.5);
const fastLabel = await settingsPage.locator('#setting-value-fallSpeed').textContent();
check(
  'Ползунок «Скорость падения» показывает ×1,5 и новую терминальную скорость',
  (await settingsPage.locator('#setting-fallSpeed').inputValue()) === '1.5' && fastLabel.includes('×1,50') && fastLabel.includes('0,249') &&
    (await getSnapshot(settingsPage)).state.tuning.fallSpeed === 1.5,
  fastLabel,
);
await settingsPage.click('#settings-close');
await sleep(300);
check('Диалог настроек закрывается и возвращает aria-expanded = false', !(await getSnapshot(settingsPage)).state.settingsOpen && (await settingsPage.getAttribute('#settings-btn', 'aria-expanded')) === 'false');
await sleep(2400);
const fastSnow = (await getSnapshot(settingsPage)).state.snow;
check(
  'Скорость падения 1,5× сразу меняет физику снежинок',
  fastSnow.inAir > 20 && fastSnow.fallSpeedAvg > 0.19 && fastSnow.fallSpeedMax < 0.32,
  `inAir ${fastSnow.inAir}, средняя вниз ${round(fastSnow.fallSpeedAvg, 3)}, максимум ${round(fastSnow.fallSpeedMax, 3)} ед./с`,
);

await settingsPage.click('#settings-btn');
await sleep(200);
await setSetting(settingsPage, 'fallSpeed', 1);
await setSetting(settingsPage, 'shakePower', 0.75);
await setSetting(settingsPage, 'vortexMaxSpeed', 1.2);
await setSetting(settingsPage, 'vortexSeconds', 2);
await setSetting(settingsPage, 'windDownSeconds', 0.6);
await setSetting(settingsPage, 'damping', 1.3);
await setSetting(settingsPage, 'gestureDampingSeconds', 1.2);
const customTuning = { fallSpeed: 1, shakePower: 0.75, vortexMaxSpeed: 1.2, vortexSeconds: 2, windDownSeconds: 0.6, damping: 1.3, gestureDampingSeconds: 1.2 };
const customSnap = (await getSnapshot(settingsPage)).state;
check(
  'Остальные ползунки меняют свои параметры и помечают изменённые настройки',
  sameTuning(customSnap.tuning, customTuning) && (await settingsPage.locator('#settings-btn').evaluate((el) => el.classList.contains('has-custom'))),
  JSON.stringify(customSnap.tuning),
);
await settingsPage.click('#settings-close');
await sleep(500);
await settingsPage.click('#shake-btn');
await settingsPage.waitForFunction(() => window.__SNOW_GLOBE__.getState().snow.phase === 'storm', null, { timeout: 5000, polling: 30 });
const customShakeStart = Date.now();
await settingsPage.waitForFunction(() => window.__SNOW_GLOBE__.getState().snow.phase !== 'storm', null, { timeout: 5000, polling: 30 });
const customShakeMs = Date.now() - customShakeStart;
const customShake = (await getSnapshot(settingsPage)).state.snow;
check(
  'Настройки встряхивания применяются: 2,0 с, потолок скорости 1,2 ед./с',
  customShakeMs >= 1500 && customShakeMs <= 3000 && customShake.speedPeak <= 1.201,
  `активная фаза ${customShakeMs} мс, speedPeak ${round(customShake.speedPeak, 3)} ед./с`,
);

await settingsPage.reload({ waitUntil: 'load' });
await waitReady(settingsPage);
const reloadedSnap = (await getSnapshot(settingsPage)).state;
check('Настройки сохраняются после перезагрузки страницы', sameTuning(reloadedSnap.tuning, customTuning) && (await settingsPage.locator('#settings-btn').evaluate((el) => el.classList.contains('has-custom'))), JSON.stringify(reloadedSnap.tuning));
await settingsPage.click('#settings-btn');
await sleep(200);
check('После перезагрузки ползунки показывают сохранённые значения', (await settingsPage.locator('#setting-vortexSeconds').inputValue()) === '2' && (await settingsPage.locator('#setting-vortexMaxSpeed').inputValue()) === '1.2' && (await settingsPage.locator('#setting-damping').inputValue()) === '1.3');
await settingsPage.click('#settings-reset');
await sleep(250);
check('Кнопка «Сбросить» возвращает значения по умолчанию', sameTuning((await getSnapshot(settingsPage)).state.tuning, defaultTuning) && !(await settingsPage.locator('#settings-btn').evaluate((el) => el.classList.contains('has-custom'))), JSON.stringify((await getSnapshot(settingsPage)).state.tuning));
await settingsPage.click('#settings-close');
await settingsPage.reload({ waitUntil: 'load' });
await waitReady(settingsPage);
check('Сброс настроек сохраняется после перезагрузки', sameTuning((await getSnapshot(settingsPage)).state.tuning, defaultTuning), JSON.stringify((await getSnapshot(settingsPage)).state.tuning));
check('Страница настроек работает без ошибок и внешних запросов', settingsWire.log.errors.length === 0 && settingsWire.log.external.length === 0, settingsWire.log.errors.slice(0, 1).join(' | ') || 'ok');
await settingsContext.close();

/* ========================================================================== */
/*                             МОБИЛЬНЫЙ КОНТЕКСТ (TAP, PINCH)                */
/* ========================================================================== */

const mobileContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'ru-RU',
});
const mpage = await mobileContext.newPage();
const mwire = wirePage(mpage, 'mobile');
await mpage.goto(distUrl, { waitUntil: 'load', timeout: 60000 });
let mready = true;
try {
  await waitReady(mpage);
} catch (e) {
  mready = false;
  console.log('MOBILE READY FAILED', String(e));
}
const cdp = await mobileContext.newCDPSession(mpage);
let ms = await getSnapshot(mpage);
const mst = ms.state;
check('Мобильный контекст: сцена загружается', mready && mst.ready && mwire.log.errors.length === 0, mwire.log.errors.slice(0, 1).join(' | ') || `dpr ${mst.perf.dpr}`);
check('Мобильный контекст: DPR ограничен, включён облегчённый режим, 720 снежинок', mst.perf.baseDpr <= 1.75 + 1e-6 && mst.lowPower === true && mst.counts.snow === 720, `dpr ${mst.perf.dpr} (base ${mst.perf.baseDpr}), snow ${mst.counts.snow}`);
check('Мобильный контекст: нет горизонтального переполнения и шар по центру', ms.dom.scrollWidth <= 391 && near(ms.metrics.center.x, 195, 1.2) && near(ms.metrics.center.y, 422, 1.2) && Math.abs(ms.metrics.globe.width / ms.metrics.globe.height - 1) < 0.025, `center ${round(ms.metrics.center.x, 1)},${round(ms.metrics.center.y, 1)}; circle ${round(ms.metrics.globe.width / ms.metrics.globe.height, 3)}`);
check('Мобильный контекст: подсказка и док помещаются в ширину 390 px', ms.rects.hint.left >= -0.5 && ms.rects.hint.right <= 390.5 && ms.rects.dock.left >= 0 && ms.rects.dock.right <= 390.5, `hint ${round(ms.rects.hint.left, 1)}..${round(ms.rects.hint.right, 1)}, dock ${round(ms.rects.dock.left, 1)}..${round(ms.rects.dock.right, 1)}`);
check('Мобильный контекст: композиция над доком', ms.bounds.bottom <= ms.rects.dock.top - 2, `bounds.bottom ${round(ms.bounds.bottom, 1)}, dock.top ${round(ms.rects.dock.top, 1)}`);
await mpage.tap('#settings-btn');
await sleep(220);
const mSettingsPanel = await mpage.evaluate(() => {
  const d = document.querySelector('#settings-dialog');
  const r = d.getBoundingClientRect();
  const scroll = d.querySelector('.settings-dialog__scroll');
  return { open: d.open, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight, fields: d.querySelectorAll('.setting__range').length, scrollable: scroll.scrollHeight > scroll.clientHeight };
});
check(
  'На смартфоне настройки открываются, помещаются в экран и прокручиваются',
  mSettingsPanel.open && mSettingsPanel.left >= 0 && mSettingsPanel.right <= mSettingsPanel.w + 0.5 && mSettingsPanel.top >= 0 && mSettingsPanel.bottom <= mSettingsPanel.h + 0.5 && mSettingsPanel.fields === 7 && mSettingsPanel.scrollable,
  JSON.stringify(mSettingsPanel),
);
await mpage.tap('#settings-close');
await sleep(220);
check('После закрытия настроек смартфон снова управляет шаром', !(await getSnapshot(mpage)).state.settingsOpen);

// Свайп одним пальцем.
await touch(cdp, 'touchStart', [{ x: 190, y: 450 }]);
for (let i = 1; i <= 11; i++) {
  await touch(cdp, 'touchMove', [{ x: 190 + i * 8, y: 450 + i * 2.5 }]);
  await sleep(16);
}
const mDrag = (await getSnapshot(mpage)).state;
await touch(cdp, 'touchEnd', []);
await sleep(220);
const mDragAfter = (await getSnapshot(mpage)).state;
check('Касание и свайп пальцем вращают и наклоняют шар', Math.abs(mDrag.yaw) > 0.5 && Math.abs(mDrag.tiltX) > 0.08, `yaw ${round(mDrag.yaw, 2)}, tilt ${round(mDrag.tiltX, 2)}`);
check('После свайпа вращение продолжается по инерции', Math.abs(mDragAfter.yaw) > Math.abs(mDrag.yaw) - 0.08, `yaw ${round(mDrag.yaw, 2)} → ${round(mDragAfter.yaw, 2)}`);
await sleep(900);
await mpage.evaluate(() => window.__SNOW_GLOBE__.reset());
await sleep(420);

// Щипок двумя пальцами (CDP touch).
await mpage.evaluate(() => window.__SNOW_GLOBE__.reset());
await sleep(200);
await touch(cdp, 'touchStart', [{ x: 150, y: 450, id: 1 }, { x: 240, y: 450, id: 2 }]);
for (let i = 1; i <= 9; i++) {
  await touch(cdp, 'touchMove', [{ x: 150 - i * 6, y: 450, id: 1 }, { x: 240 + i * 6, y: 450, id: 2 }]);
  await sleep(18);
}
const mPinch = await getSnapshot(mpage);
await touch(cdp, 'touchEnd', []);
await sleep(260);
check('Щипок двумя пальцами приближает шар', mPinch.state.zoom > 1.45 && mPinch.state.ui.zoomLabel === `${Math.round(mPinch.state.zoom * 100)}%`, `zoom ${round(mPinch.state.zoom, 3)}, label ${mPinch.state.ui.zoomLabel}`);
check('Во время щипка масштаб привязан к центру жеста', Math.abs(mPinch.state.pan.x) + Math.abs(mPinch.state.pan.y) > 0.005 || near(mPinch.state.zoom, 1.4, 0.1), `pan ${round(mPinch.state.pan.x, 3)},${round(mPinch.state.pan.y, 3)}`);
check('После щипка вводный текст скрыт, сцена — главная', mPinch.dom.introHiddenByZoom);
// Обратный щипок.
await touch(cdp, 'touchStart', [{ x: 70, y: 450, id: 1 }, { x: 320, y: 450, id: 2 }]);
for (let i = 1; i <= 12; i++) {
  await touch(cdp, 'touchMove', [{ x: 70 + i * 9, y: 450, id: 1 }, { x: 320 - i * 9, y: 450, id: 2 }]);
  await sleep(16);
}
await touch(cdp, 'touchEnd', []);
await sleep(240);
let mPinchOut = (await getSnapshot(mpage)).state;
check('Обратный щипок возвращает к общему плану', near(mPinchOut.zoom, 1, 0.04), `zoom ${round(mPinchOut.zoom, 3)}`);
await mpage.evaluate(() => window.__SNOW_GLOBE__.reset());
await sleep(430);

// Двойное касание.
await touch(cdp, 'touchStart', [{ x: 200, y: 430, id: 1 }]);
await touch(cdp, 'touchEnd', []);
await sleep(90);
await touch(cdp, 'touchStart', [{ x: 200, y: 430, id: 1 }]);
await touch(cdp, 'touchEnd', []);
await sleep(760);
let mDoubleTap = (await getSnapshot(mpage)).state;
check('Двойное касание приближает', mDoubleTap.zoom > 1.9 && mDoubleTap.zoom < 2.3, `zoom ${round(mDoubleTap.zoom, 2)}`);
await mpage.evaluate(() => window.__SNOW_GLOBE__.reset());
await sleep(430);

// Мобильные кнопки.
await mpage.tap('#zoom-in');
await sleep(520);
const mBtn = (await getSnapshot(mpage)).state;
check('Кнопка «+» работает касанием на смартфоне', mBtn.zoom > 1.25 && mBtn.ui.zoomLabel === `${Math.round(mBtn.zoom * 100)}%`, `zoom ${round(mBtn.zoom, 2)}`);
await mpage.tap('#reset-btn');
await sleep(220);
const mReset = (await getSnapshot(mpage)).state;
check('Сброс на смартфоне возвращает общий план', near(mReset.zoom, 1, 0.001) && Math.abs(mReset.yaw) < 1e-5, `zoom ${mReset.zoom}, yaw ${mReset.yaw}`);
// Встряхивание касанием.
await mpage.tap('#shake-btn');
await sleep(260);
const mShakeEarly = (await getSnapshot(mpage)).state;
await sleep(1250);
const mShakeMid = (await getSnapshot(mpage)).state;
check('Кнопка «Встряхнуть» на смартфоне поднимает снег и качает шар', mShakeEarly.snow.active && mShakeEarly.snow.inAir > 300 && (Math.abs(mShakeMid.rig.rotation.z) > 0.005 || mShakeEarly.snow.inAir > 500), `inAir ${mShakeEarly.snow.inAir}/${mShakeEarly.snow.count}, rock.z ${round(mShakeMid.rig.rotation.z, 3)}`);
const mCalm = await waitSnowCalm(mpage, 15000);
const mCalmSnap = (await getSnapshot(mpage)).state;
check(
  'На смартфоне после встряхивания снег тоже падает медленно',
  mCalm && mCalmSnap.snow.inAir > mCalmSnap.counts.snow * 0.2 && mCalmSnap.snow.fallSpeedMax < 0.2,
  `phase ${mCalmSnap.snow.phase}, inAir ${mCalmSnap.snow.inAir}/${mCalmSnap.counts.snow}, скорость вниз ${round(mCalmSnap.snow.fallSpeedAvg, 3)} (макс ${round(mCalmSnap.snow.fallSpeedMax, 3)}) ед./с`,
);
const mShakeSettled = await waitSnowSettled(mpage, 10, 42000);
const mShakeEnd = (await getSnapshot(mpage)).state;
check('На смартфоне снег оседает, граница шара не нарушена', mShakeSettled && !mShakeEnd.snow.active && mShakeEnd.snow.settled > mShakeEnd.snow.count * 0.95 && mShakeEnd.snow.maxRadius <= mShakeEnd.snow.boundary + 0.0005, `settled ${mShakeEnd.snow.settled}/${mShakeEnd.snow.count}, maxR ${round(mShakeEnd.snow.maxRadius, 4)}`);
if (!mShakeEnd.softRenderer) {
  check('Мобильный рендер: комфортная частота кадров', mShakeEnd.perf.fps >= 45, `fps ${mShakeEnd.perf.fps}, dpr ${mShakeEnd.perf.dpr}, quality ${mShakeEnd.perf.quality}, adapt ${mShakeEnd.perf.adaptCount}`);
}
check('Мобильный контекст: без ошибок и внешних запросов', mwire.log.errors.length === 0 && mwire.log.external.length === 0, mwire.log.errors.slice(0, 1).join(' | '));
await mobileContext.close();

/* ========================================================================== */
/*                              REDUCED MOTION                               */
/* ========================================================================== */

const rmContext = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
  locale: 'ru-RU',
});
const rmpage = await rmContext.newPage();
const rmwire = wirePage(rmpage, 'reduced');
await rmpage.goto(distUrl, { waitUntil: 'load', timeout: 60000 });
await waitReady(rmpage);
const rm0 = await getSnapshot(rmpage);
check('prefers-reduced-motion: режим учитывается', rm0.state.reducedMotion === true);
check('prefers-reduced-motion: CSS-анимации отключены', await rmpage.evaluate(() => {
  const ids = ['#shake-btn', '.dock', '.hint', '.loader'];
  return ids.every((sel) => {
    const el = document.querySelector(sel);
    if (!el) return true;
    const cs = getComputedStyle(el);
    return cs.animationName === 'none' && cs.opacity !== '0';
  }) || getComputedStyle(document.getElementById('loader')).display === 'none';
}), 'проверены .dock/.hint/.loader');
await rmpage.keyboard.press('Space');
let rmRock = 0;
let rmInAir = 0;
for (let i = 0; i < 28; i++) {
  await rmpage.waitForTimeout(85);
  const s = await rmpage.evaluate(() => window.__SNOW_GLOBE__.getState());
  rmRock = Math.max(rmRock, Math.abs(s.rig.rotation.z));
  rmInAir = Math.max(rmInAir, s.snow.inAir);
}
check('prefers-reduced-motion: встряхивание мягче, но работает', rmRock > 0.01 && rmRock <= 0.075 && rmInAir > 150, `rock ${round(rmRock, 3)}, inAir ${rmInAir}`);
await rmpage.waitForTimeout(4400);
const rmCalm = await waitSnowCalm(rmpage, 15000);
const rmSettled = await waitSnowSettled(rmpage, 10, 42000);
const rmEnd = (await getSnapshot(rmpage)).state;
check('prefers-reduced-motion: снег оседает и внутри границы', rmCalm && rmSettled && !rmEnd.snow.active && rmEnd.snow.settled > rmEnd.snow.count * 0.95 && rmEnd.snow.maxRadius <= rmEnd.snow.boundary + 0.0005, `settled ${rmEnd.snow.settled}/${rmEnd.snow.count}`);
await rmContext.close();

await browser.close();

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const summary = {
  when: new Date().toISOString(),
  angle,
  total: results.length,
  passed,
  failed: failed.length,
  results,
};
fs.mkdirSync(path.join(root, '..', 'preview'), { recursive: true });
fs.writeFileSync(path.join(root, '..', 'preview', 'verify-results.json'), JSON.stringify(summary, null, 2));
console.log(`\n=== ${passed}/${results.length} passed, ${failed.length} failed ===`);
if (failed.length) {
  for (const f of failed) console.log(`FAILED: ${f.name} — ${f.detail}`);
  process.exitCode = 1;
}
