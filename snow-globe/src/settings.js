import {
  SNOW_TUNING_DEFAULTS,
  SNOW_TUNING_FIELDS,
  formatSnowTuningValue,
  isDefaultSnowTuning,
  normalizeSnowTuning,
  saveSnowTuning,
} from './tuning.js';

/**
 * Панель «Настройки снега». Все поля строятся из SNOW_TUNING_FIELDS.
 * Значения применяются сразу, без перезагрузки страницы, и сохраняются
 * в localStorage текущего устройства.
 */
export function initSnowSettings({ initial, onChange = () => {} } = {}) {
  const dialog = document.getElementById('settings-dialog');
  const openButton = document.getElementById('settings-btn');
  const closeButton = document.getElementById('settings-close');
  const resetButton = document.getElementById('settings-reset');
  const fieldsHost = document.getElementById('settings-fields');
  if (!dialog || !openButton || !fieldsHost) {
    return {
      getTuning: () => normalizeSnowTuning(initial),
      open: () => {},
      close: () => {},
      reset: () => {},
    };
  }

  let value = normalizeSnowTuning(initial);
  const controls = new Map();
  fieldsHost.replaceChildren();

  for (const field of SNOW_TUNING_FIELDS) {
    const row = document.createElement('div');
    row.className = 'setting';

    const head = document.createElement('div');
    head.className = 'setting__head';

    const label = document.createElement('label');
    label.className = 'setting__label';
    label.htmlFor = `setting-${field.key}`;
    label.textContent = field.label;

    const output = document.createElement('output');
    output.className = 'setting__value';
    output.id = `setting-value-${field.key}`;
    output.setAttribute('for', `setting-${field.key}`);
    output.setAttribute('aria-live', 'polite');
    head.append(label, output);

    const input = document.createElement('input');
    input.className = 'setting__range';
    input.type = 'range';
    input.id = `setting-${field.key}`;
    input.name = field.key;
    input.min = String(field.min);
    input.max = String(field.max);
    input.step = String(field.step);
    input.value = String(value[field.key]);
    input.setAttribute('aria-describedby', `setting-hint-${field.key}`);

    const hint = document.createElement('p');
    hint.className = 'setting__hint';
    hint.id = `setting-hint-${field.key}`;
    hint.textContent = field.hint;

    row.append(head, input, hint);
    fieldsHost.append(row);
    controls.set(field.key, { input, output });

    input.addEventListener('input', () => {
      value = normalizeSnowTuning({ ...value, [field.key]: Number(input.value) });
      saveSnowTuning(value);
      sync();
      onChange(value);
    });
  }

  function sync() {
    for (const field of SNOW_TUNING_FIELDS) {
      const { input, output } = controls.get(field.key);
      input.value = String(value[field.key]);
      const text = formatSnowTuningValue(field.key, value[field.key]);
      output.textContent = text;
      input.setAttribute('aria-valuetext', text);
    }
    openButton.classList.toggle('has-custom', !isDefaultSnowTuning(value));
  }

  function setTuning(next, { persist = true } = {}) {
    value = normalizeSnowTuning(next);
    if (persist) saveSnowTuning(value);
    sync();
    onChange(value);
  }

  function open() {
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      openButton.setAttribute('aria-expanded', 'true');
      window.requestAnimationFrame(() => controls.get('fallSpeed')?.input.focus({ preventScroll: true }));
    }
  }

  function close() {
    if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    openButton.setAttribute('aria-expanded', 'false');
  }

  openButton.addEventListener('click', open);
  closeButton?.addEventListener('click', () => {
    close();
    openButton.focus({ preventScroll: true });
  });
  resetButton?.addEventListener('click', () => setTuning(SNOW_TUNING_DEFAULTS));
  dialog.addEventListener('close', () => openButton.setAttribute('aria-expanded', 'false'));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  sync();
  return {
    getTuning: () => ({ ...value }),
    setTuning,
    isOpen: () => Boolean(dialog?.open),
    open,
    close,
    reset: () => setTuning(SNOW_TUNING_DEFAULTS),
  };
}
