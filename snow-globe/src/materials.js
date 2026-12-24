import * as THREE from 'three';

const std = (params) => new THREE.MeshStandardMaterial(params);
const phys = (params) => new THREE.MeshPhysicalMaterial(params);

/**
 * Общий набор материалов. Большинство статичных деталей затем склеивается
 * батчером по этим ключам, поэтому число draw call остаётся небольшим.
 */
export function createMaterials(tx) {
  const snowBump = tx.snowBump;
  const mats = {
    woodBase: phys({
      name: 'wood-base',
      map: tx.wood.walnut,
      bumpMap: tx.wood.walnut,
      bumpScale: 0.015,
      roughness: 0.36,
      metalness: 0.03,
      clearcoat: 0.62,
      clearcoatRoughness: 0.22,
    }),
    woodRoof: std({ name: 'wood-roof', map: tx.wood.roof, roughness: 0.8 }),
    woodFrame: std({ name: 'wood-frame', color: 0x452518, roughness: 0.82 }),
    woodTrim: std({ name: 'wood-trim', color: 0x865233, roughness: 0.76 }),
    woodDoor: std({ name: 'wood-door', map: tx.wood.door, roughness: 0.62 }),
    woodLight: std({ name: 'wood-light', color: 0xb18052, roughness: 0.8 }),
    fenceWood: std({ name: 'fence-wood', color: 0x5d3e2c, roughness: 0.9 }),
    bark: std({ name: 'bark', color: 0x4d301f, roughness: 0.94 }),
    plaster: std({ name: 'plaster', color: 0xe9dfce, roughness: 0.96 }),
    plasterWarm: std({ name: 'plaster-warm', color: 0xdecdb4, roughness: 0.96 }),
    stone: std({ name: 'stone', map: tx.stone, roughness: 0.94 }),
    brick: std({ name: 'brick', map: tx.brick, roughness: 0.93 }),
    stoneDark: std({ name: 'stone-dark', color: 0x3a4047, roughness: 0.86 }),
    pathStone: std({ name: 'path-stone', color: 0x3d5063, roughness: 0.94 }),
    snow: std({
      name: 'snow',
      color: 0xf5f9ff,
      roughness: 0.93,
      bumpMap: snowBump,
      bumpScale: 0.016,
    }),
    snowMesh: std({
      name: 'snow-terrain',
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.93,
      bumpMap: snowBump,
      bumpScale: 0.014,
    }),
    ice: phys({
      name: 'ice',
      color: 0xd9efff,
      roughness: 0.12,
      metalness: 0.02,
      transparent: true,
      opacity: 0.76,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      depthWrite: false,
    }),
    foliage: std({
      name: 'foliage',
      vertexColors: true,
      roughness: 0.84,
      flatShading: true,
    }),
    shrub: std({ name: 'shrub', vertexColors: true, roughness: 0.9, flatShading: true }),
    ornament: std({
      name: 'ornament',
      vertexColors: true,
      roughness: 0.17,
      metalness: 0.32,
    }),
    ornamentGold: std({
      name: 'ornament-gold',
      color: 0xe8b754,
      roughness: 0.2,
      metalness: 0.84,
      emissive: 0x3b2206,
      emissiveIntensity: 0.34,
    }),
    garlandGold: std({
      name: 'garland-gold',
      color: 0xd9a84c,
      roughness: 0.25,
      metalness: 0.82,
      emissive: 0x3a2306,
      emissiveIntensity: 0.32,
    }),
    brass: std({
      name: 'brass',
      color: 0xc3944e,
      roughness: 0.3,
      metalness: 0.82,
      emissive: 0x2a1b08,
      emissiveIntensity: 0.22,
    }),
    brassBright: std({
      name: 'brass-bright',
      color: 0xecc57d,
      roughness: 0.2,
      metalness: 0.86,
      emissive: 0x35220a,
      emissiveIntensity: 0.28,
    }),
    metalDark: std({ name: 'metal-dark', color: 0x1c1b1e, roughness: 0.46, metalness: 0.62 }),
    coal: std({ name: 'coal', color: 0x141317, roughness: 0.78 }),
    carrot: std({ name: 'carrot', color: 0xef7b23, roughness: 0.64 }),
    scarfRed: std({ name: 'scarf-red', color: 0xbe2e2c, roughness: 0.88 }),
    hatGreen: std({ name: 'hat-green', color: 0x1f493b, roughness: 0.82 }),
    creamCloth: std({ name: 'cream-cloth', color: 0xf1e1c5, roughness: 0.9 }),
    wreathGreen: std({ name: 'wreath-green', color: 0x22543b, roughness: 0.84 }),
    wreathLight: std({ name: 'wreath-light', color: 0x3e7954, roughness: 0.84 }),
    berry: std({ name: 'berry', color: 0xc62e2d, roughness: 0.34, metalness: 0.04 }),
    cheek: std({ name: 'cheek', color: 0xe7a09a, roughness: 0.96 }),
    ribbonRed: std({ name: 'ribbon-red', color: 0xc5312e, roughness: 0.55 }),
    ribbonGold: std({ name: 'ribbon-gold', color: 0xe4b858, roughness: 0.38, metalness: 0.42 }),
    ribbonCream: std({ name: 'ribbon-cream', color: 0xf1dfbb, roughness: 0.66 }),
    giftRed: std({ name: 'gift-red', color: 0xa9272a, roughness: 0.62 }),
    giftGreen: std({ name: 'gift-green', color: 0x1f5544, roughness: 0.58 }),
    giftBlue: std({ name: 'gift-blue', color: 0x294a6b, roughness: 0.58 }),
    shutterGreen: std({ name: 'shutter-green', color: 0x234b3a, roughness: 0.8 }),
    shutterLight: std({ name: 'shutter-light', color: 0x33634c, roughness: 0.8 }),
    bulb: new THREE.MeshBasicMaterial({
      name: 'bulb',
      vertexColors: true,
      toneMapped: false,
    }),
    star: std({
      name: 'star',
      color: 0xffd77e,
      roughness: 0.26,
      metalness: 0.28,
      emissive: 0xffaa2f,
      emissiveIntensity: 2.2,
    }),
  };

  const glowTexture = tx.glow;
  mats.windowMats = tx.windows.map((tex) => {
    return new THREE.MeshBasicMaterial({
      name: 'window-glow',
      map: tex,
      toneMapped: false,
    });
  });
  mats.glowWarm = new THREE.MeshBasicMaterial({
    name: 'glow-warm',
    map: glowTexture,
    color: 0xff9840,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  mats.glowGold = new THREE.MeshBasicMaterial({
    name: 'glow-gold',
    map: glowTexture,
    color: 0xffc75d,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  mats.glowLantern = new THREE.MeshBasicMaterial({
    name: 'glow-lantern',
    map: glowTexture,
    color: 0xffb452,
    transparent: true,
    opacity: 0.66,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  mats.lanternCore = new THREE.MeshBasicMaterial({
    name: 'lantern-core',
    color: 0xffd685,
    toneMapped: false,
  });

  return mats;
}
