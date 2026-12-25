export const SNOW_TUNING_STORAGE_KEY = 'snowGlobe.tuning.v1';

export const SNOW_TUNING_DEFAULTS = Object.freeze({
  fallSpeed: 1,
  shakePower: 1,
  vortexMaxSpeed: 2,
  vortexSeconds: 3.8,
  windDownSeconds: 1,
  damping: 1,
  gestureDampingSeconds: 0.9,
});

// Базовая терминальная скорость при fallSpeed = 1 (гравитация 0,078 / сопротивление 0,47).
export const SNOW_BASE_TERMINAL = 0.078 / 0.47;

export const SNOW_TUNING_FIELDS = Object.freeze([
  {
    key: 'fallSpeed',
    label: 'Скорость падения',
    min: 0.5,
    max: 2,
    step: 0.05,
    decimals: 2,
    unit: '×',
    hint: 'Во сколько раз быстрее снежинки опускаются в спокойном воздухе — сразу после загрузки, после встряхивания и после ручных жестов. 1× — текущая скорость, ≈0,166 ед./с.',
  },
  {
    key: 'shakePower',
    label: 'Сила встряхивания',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    decimals: 2,
    unit: '×',
    hint: 'Сила начального импульса, подъёма и турбулентности вихря. Максимальная скорость снега ограничена следующим параметром.',
  },
  {
    key: 'vortexMaxSpeed',
    label: 'Максимальная скорость вихря',
    min: 1,
    max: 3,
    step: 0.1,
    decimals: 1,
    unit: 'ед./с',
    hint: 'Потолок скорости снежинки во время встряхивания. Меньше — спокойнее, больше — резче.',
  },
  {
    key: 'vortexSeconds',
    label: 'Длительность встряхивания',
    min: 2,
    max: 5,
    step: 0.1,
    decimals: 1,
    unit: 'с',
    hint: 'Сколько длится активная фаза вихря с подъёмом и перемешиванием. При уменьшении анимации — не больше 2,8 с.',
  },
  {
    key: 'windDownSeconds',
    label: 'Плавность остановки вихря',
    min: 0.3,
    max: 2,
    step: 0.1,
    decimals: 1,
    unit: 'с',
    hint: 'За сколько секунд до конца встряхивания подъём и турбулентность плавно стихают, а сопротивление растёт. Не больше половины длительности встряхивания.',
  },
  {
    key: 'damping',
    label: 'Сила торможения',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    decimals: 2,
    unit: '×',
    hint: 'Во сколько раз сильнее сопротивление воздуха при торможении после встряхивания и ручного жеста. На скорость спокойного падения не влияет.',
  },
  {
    key: 'gestureDampingSeconds',
    label: 'Торможение после ручного жеста',
    min: 0,
    max: 1.8,
    step: 0.1,
    decimals: 1,
    unit: 'с',
    hint: 'Сколько секунд после отпускания вращения или наклона действует усиленное торможение. 0 — без отдельного торможения.',
  },
]);

const FIELDS_BY_KEY = new Map(SNOW_TUNING_FIELDS.map((field) => [field.key, field]));

export function normalizeSnowTuning(source = {}) {
  const result = {};
  for (const field of SNOW_TUNING_FIELDS) {
    const raw = Number(source?.[field.key]);
    const fallback = SNOW_TUNING_DEFAULTS[field.key];
    let value = Number.isFinite(raw) ? raw : fallback;
    value = Math.min(field.max, Math.max(field.min, value));
    value = field.min + Math.round((value - field.min) / field.step) * field.step;
    result[field.key] = Number(value.toFixed(4));
  }
  // Ветер не может начинать стихать раньше, чем начался вихрь.
  result.windDownSeconds = Math.min(result.windDownSeconds, Number((result.vortexSeconds * 0.5).toFixed(4)));
  return result;
}

export function isDefaultSnowTuning(tuning) {
  const normalized = normalizeSnowTuning(tuning);
  return SNOW_TUNING_FIELDS.every((field) => normalized[field.key] === SNOW_TUNING_DEFAULTS[field.key]);
}

export function formatSnowTuningValue(key, value) {
  const field = FIELDS_BY_KEY.get(key);
  if (!field) return String(value);
  const number = Number(value).toLocaleString('ru-RU', {
    minimumFractionDigits: field.decimals,
    maximumFractionDigits: field.decimals,
  });
  if (key === 'fallSpeed') {
    const terminal = (SNOW_BASE_TERMINAL * Number(value)).toLocaleString('ru-RU', {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    });
    return `×${number} · ≈${terminal} ед./с`;
  }
  return field.unit === '×' ? `×${number}` : `${number} ${field.unit}`;
}

export function loadSnowTuning(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(SNOW_TUNING_STORAGE_KEY);
    return normalizeSnowTuning(raw ? JSON.parse(raw) : {});
  } catch {
    return normalizeSnowTuning({});
  }
}

export function saveSnowTuning(tuning, storage = globalThis.localStorage) {
  try {
    storage?.setItem(SNOW_TUNING_STORAGE_KEY, JSON.stringify(normalizeSnowTuning(tuning)));
  } catch {
    /* localStorage may be unavailable, e.g. private mode or blocked storage */
  }
}
