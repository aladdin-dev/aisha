import * as THREE from 'three';
import { GLOBE } from './config.js';

const MIN_ZOOM = 1;
const MAX_ZOOM = 2.65;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Камера + управление шаром.
 *
 * Один палец / мышь: горизонтальное вращение с инерцией и наклон по вертикали.
 * Два пальца / колесо: масштаб с якорем под курсором или серединой жеста.
 * Кнопка «Встряхнуть»: затухающее покачивание всей сборки и вихрь снежинок.
 */
export class GlobeController {
  constructor({ camera, canvas, rig, snow, ui, reducedMotion = false }) {
    this.camera = camera;
    this.canvas = canvas;
    this.rig = rig;
    this.snow = snow;
    this.ui = ui;
    this.reducedMotion = reducedMotion;

    this.fov = 25;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.fitDist = 8.5;
    this.viewport = { width: 1, height: 1 };
    this.center = new THREE.Vector3(0, GLOBE.visualCenterY, 0);
    this.offsetDir = new THREE.Vector3(0.2, 0.24, 1).normalize();
    this.cameraTarget = new THREE.Vector3();
    this.right = new THREE.Vector3(1, 0, 0);
    this.up = new THREE.Vector3(0, 1, 0);

    // Временное состояние вращения/наклона.
    this.yaw = 0;
    this.yawVel = 0;
    this.tiltX = 0;
    this.tiltXVel = 0;
    this.rockT = 10;
    this.rockDur = 2.9;
    this.rockAmp = reducedMotion ? 0.062 : 0.112;
    this.prevTiltZ = 0;

    // Жесты.
    this.pointers = new Map();
    this.dragging = false;
    this.dragId = null;
    this.lastX = 0;
    this.lastY = 0;
    this.lastMoveT = 0;
    this.pinch = null;
    this.lastTapT = 0;
    this.lastTapX = 0;
    this.lastTapY = 0;
    this.hintHidden = false;

    this.zoomAnim = null;
    this._raycaster = new THREE.Raycaster();
    this._plane = new THREE.Plane();
    this._ndc = new THREE.Vector2();
    this._p = new THREE.Vector3();
    this._q = new THREE.Vector3();
    this._delta = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._fitCamera = new THREE.PerspectiveCamera(this.fov, 1, 0.1, 100);
    this._fitSamples = this._makeFitSamples();
    // Оси камеры: наклон и крен применяются снаружи поворота вокруг вертикали,
    // поэтому направление жеста всегда совпадает с движением видимой стороны
    // шара, как бы он ни был повёрнут вокруг своей оси.
    this.back = this.offsetDir.clone();
    this._qYaw = new THREE.Quaternion();
    this._qPitch = new THREE.Quaternion();
    this._qRoll = new THREE.Quaternion();
    this._qInverse = new THREE.Quaternion();
    this._omegaWorld = new THREE.Vector3();
    this._omegaLocal = new THREE.Vector3();
    this.snowMotion = { omegaLocal: new THREE.Vector3(), strength: 0 };

    // Начальная ориентация камеры.
    this.camera.fov = this.fov;
    this.camera.near = 0.1;
    this.camera.far = 80;
    this.camera.position.copy(this.center).addScaledVector(this.offsetDir, 9);
    this.camera.lookAt(this.center);
    this.camera.updateMatrixWorld(true);
    this.right.set(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    this.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();

    this._bindUi();
    this._bindPointer();
    this._bindKeyboard();
    this._syncReadout(true);
  }

  /* ------------------------------- размеры окна ------------------------------ */

  resize(width, height) {
    this.viewport.width = width;
    this.viewport.height = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    const mobile = width <= 640;
    const short = height <= 520;
    const widthFactor = short ? 0.88 : mobile ? 0.94 : width <= 1024 ? 0.88 : 0.86;
    const heightFactor = short ? 0.64 : mobile ? 0.68 : 0.745;
    this.fitDist = this._computeFitDistance(width, height, widthFactor, heightFactor);
    this.updateCamera();
  }

  /**
   * Точки-образующие сборки: сфера стекла + точёная подставка + табличка.
   * По ним подбирается дистанция так, чтобы при любом соотношении сторон
   * кадра шар сохранял пропорции и целиком помещался в отведённую область.
   */
  _makeFitSamples() {
    const pts = [];
    const addRing = (y, r, n = 12, phase = 0) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + phase;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
    };
    // Подставка (небольшой запас на латунные обручи и табличку).
    for (const [y, r] of [
      [-1.65, 1.62],
      [-1.57, 1.67],
      [-1.42, 1.67],
      [-1.3, 1.69],
      [-1.15, 1.6],
      [-1.0, 1.48],
      [-0.89, 1.47],
      [-0.8, 1.44],
    ]) {
      addRing(y, r, 12);
    }
    // Стеклянная сфера.
    const R = GLOBE.radius;
    for (const y of [-0.75, -0.35, 0, 0.35, 0.75, 1.05, 1.3, 1.47]) {
      const r = Math.sqrt(Math.max(0, R * R - y * y));
      if (r > 0.01) addRing(y, Math.min(r, R), 12);
    }
    pts.push(new THREE.Vector3(0, R, 0), new THREE.Vector3(0, -1.65, 0));
    return pts;
  }

  _computeFitDistance(width, height, widthFactor, heightFactor) {
    const fitCam = this._fitCamera;
    fitCam.fov = this.fov;
    fitCam.aspect = width / height;
    fitCam.near = 0.1;
    fitCam.far = 100;
    fitCam.updateProjectionMatrix();
    const v = new THREE.Vector3();
    const fits = (dist) => {
      fitCam.position.copy(this.center).addScaledVector(this.offsetDir, dist);
      fitCam.lookAt(this.center);
      fitCam.updateMatrixWorld(true);
      for (let i = 0; i < this._fitSamples.length; i++) {
        v.copy(this._fitSamples[i]).project(fitCam);
        if (Math.abs(v.x) > widthFactor || Math.abs(v.y) > heightFactor) return false;
      }
      return true;
    };
    let lo = 2;
    let hi = 60;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) * 0.5;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return hi * 1.008;
  }

  /* ------------------------------- камера и зум ------------------------------ */

  _applyCamera() {
    this._target
      .copy(this.center)
      .addScaledVector(this.right, this.panX)
      .addScaledVector(this.up, this.panY);
    this.camera.position.copy(this._target).addScaledVector(this.offsetDir, this.fitDist / this.zoom);
    this.camera.lookAt(this._target);
    this.camera.updateMatrixWorld(true);
  }

  updateCamera() {
    const maxPan = Math.max(0, Math.min(0.92, (this.zoom - 1) * 1.12));
    const panLen = Math.hypot(this.panX, this.panY);
    if (panLen > maxPan) {
      const s = maxPan / panLen;
      this.panX *= s;
      this.panY *= s;
    }
    this._applyCamera();
  }

  _setZoomAt(nextZoom, ndcX, ndcY) {
    const z = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(z - this.zoom) < 1e-5) return;

    // При возврате к общему плану мягко убираем смещение камеры.
    if (z <= MIN_ZOOM + 0.004) {
      this.zoom = z;
      this.panX = 0;
      this.panY = 0;
      this.updateCamera();
      this._syncReadout();
      return;
    }

    // Точка на плоскости, перпендикулярной взгляду и проходящей через цель.
    // При изменении зума удерживаем её под пальцем/курсором.
    this._plane.setFromNormalAndCoplanarPoint(this.offsetDir, this._target);
    this._ndc.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._ndc, this.camera);
    const before = this._raycaster.ray.intersectPlane(this._plane, this._p);

    this.zoom = z;
    this._applyCamera();
    if (before) {
      this._raycaster.setFromCamera(this._ndc, this.camera);
      const after = this._raycaster.ray.intersectPlane(this._plane, this._q);
      if (after) {
        this._delta.subVectors(this._p, this._q);
        this.panX += this._delta.dot(this.right);
        this.panY += this._delta.dot(this.up);
      }
    }
    this.updateCamera();
    this._syncReadout();
  }

  _clientToNdc(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return [
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    ];
  }

  zoomBy(factor, clientX = null, clientY = null, animated = true) {
    const target = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    let ndc = [0, 0];
    if (clientX !== null && clientY !== null) ndc = this._clientToNdc(clientX, clientY);
    if (animated) {
      this._animateZoom(target, ndc[0], ndc[1], this.reducedMotion ? 0.01 : 0.38);
    } else {
      this.zoomAnim = null;
      this._setZoomAt(target, ndc[0], ndc[1]);
    }
    this._hideHint();
  }

  _animateZoom(toZoom, ndcX, ndcY, duration) {
    this.zoomAnim = {
      from: this.zoom,
      to: clamp(toZoom, MIN_ZOOM, MAX_ZOOM),
      t: 0,
      duration,
      ndcX,
      ndcY,
    };
  }

  /* --------------------------------- UI и ввод -------------------------------- */

  _bindUi() {
    const { shakeBtn, zoomInBtn, zoomOutBtn, resetBtn } = this.ui;
    shakeBtn?.addEventListener('click', () => this.triggerShake());
    zoomInBtn?.addEventListener('click', () => this.zoomBy(1.32, null, null, true));
    zoomOutBtn?.addEventListener('click', () => this.zoomBy(1 / 1.32, null, null, true));
    resetBtn?.addEventListener('click', () => this.resetView());
  }

  _bindPointer() {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    el.addEventListener('pointermove', (e) => this._onPointerMove(e));
    el.addEventListener('pointerup', (e) => this._onPointerUp(e, false));
    el.addEventListener('pointercancel', (e) => this._onPointerUp(e, true));
    el.addEventListener('lostpointercapture', (e) => {
      if (this.pointers.has(e.pointerId)) this._onPointerUp(e, true);
    });
    el.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
    el.addEventListener('dblclick', (e) => {
      e.preventDefault();
      const target = this.zoom < 1.55 ? 2.15 : 1;
      const [nx, ny] = this._clientToNdc(e.clientX, e.clientY);
      this._animateZoom(target, nx, ny, this.reducedMotion ? 0.01 : 0.46);
      this._hideHint();
    });
  }

  _onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.zoomAnim = null;
    this.canvas.classList.add('is-grabbing');

    if (this.pointers.size === 1) {
      this.dragging = true;
      this.dragId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lastMoveT = performance.now();
      this.yawVel = 0;
      this.tiltXVel = 0;
      this.pinch = null;
    } else if (this.pointers.size === 2) {
      this.dragging = false;
      this.dragId = null;
      this.pinch = this._makePinch();
    }
  }

  _makePinch() {
    const pts = [...this.pointers.values()];
    const dx = pts[0].x - pts[1].x;
    const dy = pts[0].y - pts[1].y;
    return {
      dist: Math.max(8, Math.hypot(dx, dy)),
      midX: (pts[0].x + pts[1].x) / 2,
      midY: (pts[0].y + pts[1].y) / 2,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
    };
  }

  _onPointerMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.pinch && this.pointers.size >= 2) {
      const pts = [...this.pointers.values()];
      const dx = pts[0].x - pts[1].x;
      const dy = pts[0].y - pts[1].y;
      const dist = Math.max(8, Math.hypot(dx, dy));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextZoom = clamp(this.pinch.zoom * (dist / this.pinch.dist), MIN_ZOOM, MAX_ZOOM);
      const [nx, ny] = this._clientToNdc(midX, midY);
      this._setZoomAt(nextZoom, nx, ny);
      this._hideHint();
      return;
    }

    if (!this.dragging || e.pointerId !== this.dragId) return;
    const now = performance.now();
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    const dt = Math.max(0.006, (now - this.lastMoveT) / 1000);
    if (Math.abs(dx) + Math.abs(dy) < 0.01) return;

    const yawDelta = dx * 0.0092;
    this.yaw += yawDelta;
    const instantYawVel = clamp(yawDelta / dt, -7.5, 7.5);
    this.yawVel = this.yawVel * 0.55 + instantYawVel * 0.45;
    this.tiltX = clamp(this.tiltX + dy * 0.006, -0.4, 0.4);
    this.tiltXVel = clamp(this.tiltXVel * 0.55 + (dy * 0.006) / dt * 0.45, -3.4, 3.4);

    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.lastMoveT = now;
    this._hideHint();
  }

  _onPointerUp(e, cancelled) {
    const had = this.pointers.has(e.pointerId);
    if (!had) return;
    this.pointers.delete(e.pointerId);
    if (this.canvas.hasPointerCapture?.(e.pointerId)) {
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
    }

    const wasPinch = Boolean(this.pinch);
    if (this.pointers.size < 2) this.pinch = null;

    if (this.pointers.size === 1 && !wasPinch) {
      const [id, p] = [...this.pointers.entries()][0];
      this.dragging = true;
      this.dragId = id;
      this.lastX = p.x;
      this.lastY = p.y;
      this.lastMoveT = performance.now();
    } else if (this.pointers.size === 1 && wasPinch) {
      const [id, p] = [...this.pointers.entries()][0];
      this.dragging = true;
      this.dragId = id;
      this.lastX = p.x;
      this.lastY = p.y;
      this.lastMoveT = performance.now();
      this.yawVel = 0;
      this.tiltXVel = 0;
    } else if (this.pointers.size === 0) {
      this.dragging = false;
      this.dragId = null;
      this.canvas.classList.remove('is-grabbing');
      if (!wasPinch && !cancelled && e.pointerType !== 'mouse') {
        // Двойное касание — увеличить/вернуть общий план.
        const now = performance.now();
        const isDoubleTap =
          now - this.lastTapT < 320 &&
          Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) < 34;
        if (isDoubleTap) {
          const target = this.zoom < 1.55 ? 2.15 : 1;
          const [nx, ny] = this._clientToNdc(e.clientX, e.clientY);
          this._animateZoom(target, nx, ny, this.reducedMotion ? 0.01 : 0.46);
          this.lastTapT = 0;
        } else {
          this.lastTapT = now;
          this.lastTapX = e.clientX;
          this.lastTapY = e.clientY;
        }
      }
    }
  }

  _onWheel(e) {
    e.preventDefault();
    this.zoomAnim = null;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 240 : 1;
    const dy = clamp(e.deltaY * unit, -260, 260);
    const factor = Math.exp(-dy * 0.00145);
    const [nx, ny] = this._clientToNdc(e.clientX, e.clientY);
    this._setZoomAt(this.zoom * factor, nx, ny);
    this._hideHint();
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const target = e.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      // Пока открыты настройки, клавиши работают только с ползунками и диалогом.
      if (target?.closest?.('dialog[open]') || document.querySelector('dialog[open]')) return;
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        if (tag === 'button' || tag === 'a') return;
        e.preventDefault();
        this.triggerShake();
      } else if (e.code === 'KeyR') {
        this.resetView();
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.yawVel = clamp(this.yawVel - 2.6, -7.5, 7.5);
        this._hideHint();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.yawVel = clamp(this.yawVel + 2.6, -7.5, 7.5);
        this._hideHint();
      } else if (e.key === '+' || e.key === '=') {
        this.zoomBy(1.3, null, null, true);
      } else if (e.key === '-' || e.key === '_') {
        this.zoomBy(1 / 1.3, null, null, true);
      }
    });
  }

  _hideHint() {
    if (this.hintHidden) return;
    this.hintHidden = true;
    this.ui.hint?.classList.add('is-hidden');
  }

  _syncReadout(force = false) {
    const value = Math.round(this.zoom * 100);
    if (force || this._lastShownZoom !== value) {
      this._lastShownZoom = value;
      if (this.ui.zoomReadout) this.ui.zoomReadout.textContent = `${value}%`;
    }
    if (this.ui.zoomOutBtn) this.ui.zoomOutBtn.disabled = this.zoom <= MIN_ZOOM + 0.004;
    if (this.ui.zoomInBtn) this.ui.zoomInBtn.disabled = this.zoom >= MAX_ZOOM - 0.004;
    this.canvas.closest('.app')?.classList.toggle('is-zoomed', this.zoom > 1.07);
  }

  /* ------------------------- встряхивание и сброс вида ------------------------ */

  triggerShake() {
    this.rockT = 0;
    this.rockDur = this.reducedMotion ? 2.0 : 2.95;
    this.rockAmp = this.reducedMotion ? 0.058 : 0.112;
    this.snow.shake(1);
    this._hideHint();
    if (this.ui.shakeBtn) {
      this.ui.shakeBtn.classList.remove('is-active');
      // Перезапуск CSS-анимации иконки.
      void this.ui.shakeBtn.offsetWidth;
      this.ui.shakeBtn.classList.add('is-active');
      window.setTimeout(() => this.ui.shakeBtn?.classList.remove('is-active'), 780);
    }
    if (navigator.vibrate) {
      try {
        navigator.vibrate(12);
      } catch {
        /* noop */
      }
    }
  }

  resetView() {
    this.zoomAnim = null;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.yaw = 0;
    this.yawVel = 0;
    this.tiltX = 0;
    this.tiltXVel = 0;
    this.prevTiltZ = 0;
    this.rockT = 10;
    this.snowMotion.omegaLocal.set(0, 0, 0);
    this.snowMotion.strength = 0;
    this.rig.position.y = 0;
    this.rig.quaternion.identity();
    this.updateCamera();
    this._syncReadout();
    this._hideHint();
  }

  /* ---------------------------------- кадр ---------------------------------- */

  update(dt, time) {
    const step = Math.min(dt, 0.05);

    // Инерция вращения и мягкое возвращение наклона после отпускания.
    if (!this.dragging) {
      this.yaw += this.yawVel * step;
      this.yawVel *= Math.exp(-2.6 * step);
      if (Math.abs(this.yawVel) < 0.001) this.yawVel = 0;
      this.tiltXVel += (-54 * this.tiltX - 11.5 * this.tiltXVel) * step;
      this.tiltX += this.tiltXVel * step;
      if (Math.abs(this.tiltX) < 0.0002 && Math.abs(this.tiltXVel) < 0.002) {
        this.tiltX = 0;
        this.tiltXVel = 0;
      }
    }

    // Если палец/мышь замерли на месте, скорость жеста гаснет — снег и крен
    // не должны «залипать» в возбуждённом состоянии.
    if (this.dragging && performance.now() - this.lastMoveT > 70) {
      const calm = Math.exp(-13 * step);
      this.yawVel *= calm;
      this.tiltXVel *= calm;
      if (Math.abs(this.yawVel) < 0.002) this.yawVel = 0;
      if (Math.abs(this.tiltXVel) < 0.002) this.tiltXVel = 0;
    }

    // Лёгкий крен от скорости вращения — шар «живёт» в руках.
    const bankTarget = clamp(-this.yawVel * 0.022, -0.08, 0.08);
    const previousRoll = this.prevTiltZ;
    this.prevTiltZ = damp(this.prevTiltZ, bankTarget, 7, step);
    const rollVel = step > 1e-4 ? clamp((this.prevTiltZ - previousRoll) / step, -1.5, 1.5) : 0;

    // Затухающее покачивание после кнопки.
    let rockZ = 0;
    let rockX = 0;
    let bob = 0;
    if (this.rockT < this.rockDur) {
      this.rockT += step;
      const t = this.rockT;
      const decay = Math.exp(-1.22 * t);
      const settle = Math.sin(Math.min(1, (this.rockDur - t) / 0.5) * Math.PI * 0.5);
      const w = 11.4;
      rockZ = this.rockAmp * decay * settle * (Math.sin(w * t) + 0.24 * Math.sin(5.2 * t + 0.4));
      rockX = this.rockAmp * 0.3 * decay * settle * Math.sin(w * t + 1.05);
      bob = 0.019 * decay * Math.sin(w * t + 0.35);
    } else if (this.rig.position.y !== 0) {
      this.rig.position.y = 0;
    }
    this.rig.position.y = this.rockT < this.rockDur ? bob : 0;

    // Угловая скорость ручного вращения/наклона в локальных координатах шара.
    // Она передаётся снегу: при вращении снежинки закручиваются, при наклоне —
    // приходят в движение и постепенно снова ложатся.
    this._omegaWorld
      .set(0, 0, 0)
      .addScaledVector(WORLD_UP, this.yawVel)
      .addScaledVector(this.right, this.tiltXVel)
      .addScaledVector(this.back, rollVel);
    this._qInverse.copy(this.rig.quaternion).invert();
    this._omegaLocal.copy(this._omegaWorld).applyQuaternion(this._qInverse);
    this.snowMotion.omegaLocal.copy(this._omegaLocal);
    this.snowMotion.strength = this._omegaLocal.length();

    // Внешний экранный наклон (вокруг оси «вправо») и крен (вокруг оси взгляда)
    // применяются поверх поворота вокруг мировой вертикали. Поэтому при любом
    // yaw вертикальный жест двигает видимую сторону шара вниз/вверх одинаково.
    this._qYaw.setFromAxisAngle(WORLD_UP, this.yaw);
    this._qPitch.setFromAxisAngle(this.right, this.tiltX + rockX);
    this._qRoll.setFromAxisAngle(this.back, this.prevTiltZ + rockZ);
    this.rig.quaternion.copy(this._qPitch).multiply(this._qRoll).multiply(this._qYaw);

    // Плавная анимация кнопок масштаба / двойного клика.
    if (this.zoomAnim) {
      const a = this.zoomAnim;
      a.t += step;
      const k = Math.min(1, a.t / a.duration);
      this._setZoomAt(a.from + (a.to - a.from) * easeInOutCubic(k), a.ndcX, a.ndcY);
      if (k >= 1) this.zoomAnim = null;
    }

    // Если масштаб уменьшился, плавно подтягиваем панораму к центру.
    const maxPan = Math.max(0, Math.min(0.92, (this.zoom - 1) * 1.12));
    const panLen = Math.hypot(this.panX, this.panY);
    if (panLen > maxPan + 0.0002) {
      const s = maxPan / panLen;
      this.panX *= s;
      this.panY *= s;
    }
    this.updateCamera();
  }
}

export { MIN_ZOOM, MAX_ZOOM };
