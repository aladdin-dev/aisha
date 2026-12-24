// Единая геометрия сцены. Все размеры — в условных единицах сцены.
export const GLOBE = {
  radius: 1.55,
  groundY: -0.79,
  // Радиус окружности, по которой стекло встречается с заснеженной поверхностью.
  rimRadius: Math.sqrt(1.55 * 1.55 - 0.79 * 0.79),
  particleRadius: 1.505,
  baseBottom: -1.65,
  objectWidth: 3.34,
  objectHeight: 3.22,
  visualCenterY: 0,
};

export const HOUSE = {
  x: -0.3,
  z: -0.12,
  rotY: 0.17,
  width: 1.06,
  depth: 0.7,
  floorH: 0.07,
  wallH: 0.62,
  ridgeY: 1.32,
  eaveY: 0.65,
  eaveX: 0.7,
  roofSlabLen: 0.969,
  roofAngle: Math.atan2(0.67, 0.7),
  roofDepth: 0.98,
  chimneyX: -0.27,
  chimneyZ: -0.1,
  chimneyTop: 1.505,
};

export const TREE = {
  x: 0.74,
  z: -0.14,
  height: 1.41,
  radius: 0.46,
};

export const SNOWMAN = {
  x: 0.42,
  z: 0.4,
};

export const PINES = [
  { x: -0.98, z: -0.38, h: 0.54, r: 0.17 },
  { x: -0.76, z: -0.73, h: 0.72, r: 0.2 },
  { x: -0.08, z: -0.97, h: 0.52, r: 0.16 },
  { x: 0.68, z: -0.84, h: 0.7, r: 0.19 },
  { x: 1.02, z: -0.37, h: 0.5, r: 0.16 },
];
