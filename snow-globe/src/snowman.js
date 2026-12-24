import * as THREE from 'three';
import { GeoBatch, addRod } from './geom.js';
import { GLOBE, SNOWMAN } from './config.js';

export function buildSnowman(mats) {
  const group = new THREE.Group();
  group.name = 'snowman';
  group.position.set(SNOWMAN.x, GLOBE.groundY, SNOWMAN.z);
  group.rotation.y = -0.16;

  const batch = new GeoBatch();
  const ball = new THREE.SphereGeometry(1, 22, 16);
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const icoSmall = new THREE.IcosahedronGeometry(1, 0);

  // Основание-сугроб и три снежных шара.
  batch.add(ball, mats.snow, { pos: [0.0, 0.008, 0.015], scale: [0.255, 0.07, 0.23] });
  batch.add(ball, mats.snow, { pos: [0, 0.165, 0], scale: [0.198, 0.202, 0.194] });
  batch.add(ball, mats.snow, { pos: [0, 0.392, 0], scale: [0.146, 0.142, 0.144] });
  batch.add(ball, mats.snow, { pos: [0, 0.613, 0.004], scale: [0.108, 0.106, 0.108] });

  // Глаза, улыбка, пуговицы.
  for (const sx of [-1, 1]) {
    batch.add(ball, mats.coal, { pos: [sx * 0.035, 0.635, 0.099], scale: [0.0115, 0.013, 0.008] });
  }
  const smile = [
    [-0.051, 0.602, 0.101],
    [-0.031, 0.59, 0.107],
    [0, 0.583, 0.11],
    [0.031, 0.59, 0.107],
    [0.051, 0.602, 0.101],
  ];
  for (const p of smile) batch.add(icoSmall, mats.coal, { pos: p, scale: [0.0075, 0.0075, 0.006] });
  batch.add(ball, mats.coal, { pos: [0, 0.246, 0.184], scale: [0.016, 0.015, 0.01] });
  batch.add(ball, mats.coal, { pos: [0, 0.186, 0.195], scale: [0.016, 0.015, 0.01] });
  batch.add(ball, mats.coal, { pos: [0, 0.405, 0.144], scale: [0.015, 0.014, 0.009] });

  // Морковка.
  batch.add(new THREE.ConeGeometry(0.022, 0.115, 9, 1), mats.carrot, {
    pos: [0.004, 0.614, 0.154],
    rot: [Math.PI / 2, 0.14, 0],
  });
  // Румянец.
  for (const sx of [-1, 1]) {
    batch.add(ball, mats.cheek, {
      pos: [sx * 0.069, 0.601, 0.081],
      rot: [0, sx * 0.7, 0],
      scale: [0.022, 0.013, 0.008],
    });
  }

  // Веточки-руки с маленькими развилками.
  addRod(batch, mats.bark, [-0.152, 0.452, 0.0], [-0.345, 0.552, 0.026], 0.0085, 0.0105, { radial: 6 });
  addRod(batch, mats.bark, [-0.268, 0.512, 0.017], [-0.312, 0.622, 0.038], 0.0058, 0.0075, { radial: 5 });
  addRod(batch, mats.bark, [-0.268, 0.512, 0.017], [-0.36, 0.485, 0.05], 0.0055, 0.007, { radial: 5 });
  addRod(batch, mats.bark, [0.152, 0.452, 0.0], [0.345, 0.565, 0.032], 0.0085, 0.0105, { radial: 6 });
  addRod(batch, mats.bark, [0.264, 0.519, 0.02], [0.318, 0.63, 0.052], 0.0058, 0.0075, { radial: 5 });
  addRod(batch, mats.bark, [0.264, 0.519, 0.02], [0.365, 0.535, 0.06], 0.0055, 0.007, { radial: 5 });

  // Шарф: объёмное кольцо, узел и свисающий конец с бахромой.
  const scarfRing = new THREE.TorusGeometry(0.078, 0.027, 10, 26);
  batch.add(scarfRing, mats.scarfRed, { pos: [0, 0.523, 0.002], rot: [Math.PI / 2, 0, 0], scale: [1.06, 1.0, 0.92] });
  batch.add(ball, mats.scarfRed, { pos: [0.057, 0.52, 0.088], scale: [0.043, 0.036, 0.034] });
  batch.add(new THREE.BoxGeometry(0.07, 0.165, 0.03), mats.scarfRed, {
    pos: [0.064, 0.438, 0.128],
    rot: [0.1, 0, -0.1],
  });
  batch.add(new THREE.BoxGeometry(0.073, 0.022, 0.033), mats.creamCloth, {
    pos: [0.061, 0.492, 0.13],
    rot: [0.1, 0, -0.1],
  });
  batch.add(new THREE.BoxGeometry(0.073, 0.018, 0.033), mats.creamCloth, {
    pos: [0.052, 0.369, 0.128],
    rot: [0.1, 0, -0.1],
  });
  for (let i = 0; i < 4; i++) {
    batch.add(new THREE.BoxGeometry(0.009, 0.045, 0.012), mats.scarfRed, {
      pos: [0.024 + i * 0.019, 0.34 - i * 0.003, 0.133],
      rot: [0.1, 0, -0.1 + (i - 1.5) * 0.05],
    });
  }
  // Второй короткий хвостик.
  batch.add(new THREE.BoxGeometry(0.06, 0.105, 0.026), mats.scarfRed, {
    pos: [0.008, 0.462, 0.133],
    rot: [0.08, 0, 0.12],
  });
  batch.add(new THREE.BoxGeometry(0.062, 0.015, 0.029), mats.creamCloth, {
    pos: [0.014, 0.42, 0.135],
    rot: [0.08, 0, 0.12],
  });

  // Шапка с пушистым помпоном.
  batch.add(new THREE.CylinderGeometry(0.123, 0.126, 0.054, 26, 1), mats.creamCloth, { pos: [0, 0.706, 0.003] });
  batch.add(new THREE.CylinderGeometry(0.083, 0.112, 0.155, 22, 1), mats.hatGreen, { pos: [0, 0.798, 0.0] });
  batch.add(ball, mats.creamCloth, { pos: [0.004, 0.889, 0.0], scale: [0.045, 0.044, 0.045] });
  // Снежок на шапке и на плече.
  batch.add(ball, mats.snow, { pos: [-0.038, 0.745, 0.09], scale: [0.046, 0.02, 0.032] });
  batch.add(ball, mats.snow, { pos: [-0.125, 0.513, 0.045], scale: [0.052, 0.027, 0.048] });
  batch.add(ico, mats.snow, { pos: [0.128, 0.505, 0.036], scale: [0.03, 0.02, 0.033] });

  batch.build(group);
  return { group };
}
