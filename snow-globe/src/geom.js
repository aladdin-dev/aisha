import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _color = new THREE.Color();

/**
 * Превращает краткое описание трансформации в Matrix4.
 * Поддерживает pos / rot / quat / scale, а также готовую Matrix4.
 */
export function makeMatrix(t = {}) {
  if (t instanceof THREE.Matrix4) return t.clone();
  const { pos = [0, 0, 0], rot = [0, 0, 0], quat = null, scale = [1, 1, 1], order = 'XYZ' } = t;
  _pos.set(pos[0], pos[1], pos[2]);
  if (quat) {
    _quat.set(quat[0], quat[1], quat[2], quat[3]);
  } else {
    _euler.set(rot[0], rot[1], rot[2], order);
    _quat.setFromEuler(_euler);
  }
  if (typeof scale === 'number') _scale.set(scale, scale, scale);
  else _scale.set(scale[0], scale[1], scale[2]);
  return new THREE.Matrix4().compose(_pos, _quat, _scale);
}

function prepareGeometry(src, material, color) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  const keepColor = Boolean(material.vertexColors);
  for (const name of Object.keys(g.attributes)) {
    if (name === 'position' || name === 'normal' || name === 'uv') continue;
    if (name === 'color' && keepColor) continue;
    g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  if (keepColor) {
    if (color !== null && color !== undefined) {
      _color.set(color);
      const count = g.attributes.position.count;
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = _color.r;
        arr[i * 3 + 1] = _color.g;
        arr[i * 3 + 2] = _color.b;
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
    } else if (!g.attributes.color) {
      const count = g.attributes.position.count;
      const arr = new Float32Array(count * 3).fill(1);
      g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
    }
  }
  g.morphAttributes = {};
  return g;
}

/**
 * Небольшой батчер: копит геометрию по материалам и склеивает её в один
 * draw call на материал. Это заметно снижает нагрузку на мобильных GPU.
 */
export class GeoBatch {
  constructor() {
    this.groups = new Map();
  }

  add(geometry, material, transform = {}, color = null) {
    const g = prepareGeometry(geometry, material, color);
    if (transform) g.applyMatrix4(makeMatrix(transform));
    let list = this.groups.get(material);
    if (!list) {
      list = [];
      this.groups.set(material, list);
    }
    list.push(g);
    return this;
  }

  box(w, h, d, pos, material, rot = [0, 0, 0], opts = {}) {
    const geo = opts.bevel
      ? new RoundedBoxGeometry(w, h, d, opts.segments ?? 3, opts.bevel)
      : new THREE.BoxGeometry(w, h, d);
    this.add(geo, material, { pos, rot }, opts.color ?? null);
    return this;
  }

  build(parent, { cast = true, receive = true } = {}) {
    const meshes = [];
    for (const [material, geometries] of this.groups) {
      if (!geometries.length) continue;
      const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
      if (!merged) {
        console.warn('GeoBatch: не удалось склеить геометрию для', material.name || material.uuid);
        continue;
      }
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = cast && !material.transparent && !material.userData?.noCast;
      mesh.receiveShadow = receive && !material.userData?.noReceive;
      if (material.userData?.renderOrder) mesh.renderOrder = material.userData.renderOrder;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.groups.clear();
    return meshes;
  }
}

/** Стержень (цилиндр) между двумя точками; удобен для веток, перекладин и лучей. */
export function addRod(batch, material, a, b, radiusEnd, radiusStart = radiusEnd, opts = {}) {
  const va = Array.isArray(a) ? new THREE.Vector3(a[0], a[1], a[2]) : a;
  const vb = Array.isArray(b) ? new THREE.Vector3(b[0], b[1], b[2]) : b;
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  if (len < 1e-6) return null;
  const geo = new THREE.CylinderGeometry(radiusEnd, radiusStart, len, opts.radial ?? 6, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, dir.normalize());
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
  batch.add(geo, material, { pos: mid.toArray(), quat: q.toArray() }, opts.color ?? null);
  return geo;
}

export function makeStarGeometry(outer = 0.12, inner = 0.052, depth = 0.035, bevel = 0.006) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    // Один луч смотрит строго вверх (угол +90°).
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geo.center();
  return geo;
}

export function hexToLinear(hex) {
  return new THREE.Color(hex);
}

export { RoundedBoxGeometry };
