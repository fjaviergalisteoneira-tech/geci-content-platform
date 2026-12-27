const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('La app no responde. Comprueba que su ventana sigue abierta.'), { offline: true });
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

const FORMAT_NAMES = { horizontal: 'Horizontal (16:9)', vertical: 'Vertical (9:16)', cuadrado: 'Cuadrado (1:1)' };
const state = { catalog: null, settings: null, local: null, template: null, category: 'Todas', image: null, sending: false };
const engine = () => document.querySelector('[name=engine]:checked').value;
const template = () => state.catalog.templates.find((t) => t.id === state.template);

// ---------- Foto ----------
// Se recodifica a JPEG: admite cualquier formato que lea el navegador, corrige la
// orientación y elimina los metadatos (ubicación GPS incluida) antes de enviarla.
async function loadImage(file) {
  $('form-error').textContent = '';
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    $('form-error').textContent = 'No se puede leer esa imagen. Prueba con JPG, PNG o WebP.';
    return;
  }
  const { width, height } = bitmap;
  const ratio = width / height;
  if (Math.min(width, height) < 300 || ratio > 2.5 || ratio < 0.4) {
    $('form-error').textContent = `La foto mide ${width}×${height}. Necesita al menos 300 px por lado y no ser más alargada de 2,5:1.`;
    return;
  }
  const scale = Math.min(1, 2048 / Math.max(width, height));
  const canvas = el('canvas', { width: Math.round(width * scale), height: Math.round(height * scale) });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.93));
  const dataUrl = await new Promise((r) => {
    const reader = new FileReader();
    reader.onload = () => r(reader.result);
    reader.readAsDataURL(blob);
  });
  state.image = dataUrl.split(',')[1];
  URL.revokeObjectURL($('preview').src);
  $('preview').src = URL.createObjectURL(blob);
  $('preview').hidden = false;
  $('drop-text').hidden = true;
  $('format').value = ratio > 1.2 ? 'horizontal' : ratio < 0.83 ? 'vertical' : 'cuadrado';
}

// ---------- Formulario ----------
function fill(select, options) {
  const previous = select.value;
  select.replaceChildren(...options.map(([value, text]) => el('option', { value, textContent: text })));
  if (options.some(([value]) => String(value) === previous)) select.value = previous;
}

function engineNote() {
  if (engine() === 'fal') return state.settings.hasKey ? '' : 'Falta la clave de fal.ai: añádela en Ajustes.';
  const comfy = state.local?.comfy;
  if (!comfy) return 'Buscando ComfyUI…';
  if (!comfy.connected) return 'ComfyUI no está abierto. Consulta Ajustes para ver si tu equipo sirve.';
  if (comfy.missing.length) return `ComfyUI está abierto, pero faltan modelos: ${comfy.missing.join(', ')}`;
  return 'ComfyUI conectado.';
}

function renderForm() {
  const cloud = engine() === 'fal';
  if (!cloud && template()?.kind === 'effect') state.template = null;
  const isEffect = template()?.kind === 'effect';
  const { models, effectModel, localModel } = state.catalog;
  fill($('model'), isEffect ? [['', effectModel.name]] : cloud ? models.map((m) => [m.id, m.name]) : [['', localModel.name]]);
  $('model').disabled = isEffect || !cloud;
  const model = !cloud ? localModel : isEffect ? effectModel : models.find((m) => m.id === $('model').value);
  fill($('duration'), model.durations.map((d) => [d, `${d} segundos`]));
  $('format-field').hidden = cloud;
  $('detail-field').hidden = isEffect;
  $('engine-note').textContent = engineNote();
  $('cost').replaceChildren(...(cloud
    ? [`Coste aproximado: ${model.prices[$('duration').value].toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ (tarifa a ${state.catalog.pricesDate}). `, el('a', { href: `https://fal.ai/models/${model.endpoint}`, target: '_blank', rel: 'noreferrer', textContent: 'Ver precio actual' })]
    : ['Se genera en tu equipo, sin pago por vídeo.']));
  $('submit').disabled = state.sending;
  renderTemplates();
}

function renderTemplates() {
  const { templates } = state.catalog;
  const categories = ['Todas', ...new Set(templates.map((t) => t.category))];
  $('filters').replaceChildren(...categories.map((name) => {
    const button = el('button', { type: 'button', textContent: name, onclick: () => { state.category = name; renderTemplates(); } });
    button.setAttribute('aria-pressed', name === state.category);
    return button;
  }));
  const cloud = engine() === 'fal';
  const focused = document.activeElement?.name === 'template' && document.activeElement.value;
  $('templates').replaceChildren(...templates
    .filter((t) => state.category === 'Todas' || t.category === state.category)
    .map((t) => {
      const input = el('input', {
        type: 'radio', name: 'template', value: t.id, checked: t.id === state.template,
        disabled: !cloud && t.kind === 'effect',
        onchange: () => { state.template = t.id; renderForm(); },
      });
      const card = el('label', { className: 'template' }, input, el('b', { textContent: t.name }), el('span', { textContent: t.description }));
      if (t.kind === 'effect') card.append(el('em', { textContent: 'Solo con API' }));
      return card;
    }));
  if (focused) document.querySelector(`[name=template][value="${focused}"]`)?.focus();
}

$('create').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('form-error').textContent = '';
  try {
    if (!state.image) throw new Error('Elige una foto.');
    if (!state.template) throw new Error('Elige una plantilla.');
    state.sending = true;
    $('submit').disabled = true;
    await api('jobs', { method: 'POST', body: {
      template: state.template, engine: engine(), model: $('model').value, duration: Number($('duration').value),
      format: $('format').value, detail: $('detail').value, image: state.image,
    } });
    await refreshJobs();
    $('jobs').firstElementChild.scrollIntoView({ block: 'nearest' });
  } catch (err) {
    $('form-error').textContent = err.message;
  } finally {
    state.sending = false;
    $('submit').disabled = false;
  }
});

for (const radio of document.querySelectorAll('[name=engine]')) {
  radio.addEventListener('change', () => { renderForm(); if (engine() === 'comfy') refreshLocal(); });
}
$('model').addEventListener('change', renderForm);
$('duration').addEventListener('change', renderForm);
$('file').addEventListener('change', () => { if ($('file').files[0]) loadImage($('file').files[0]); $('file').value = ''; });
for (const type of ['dragover', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, (event) => {
    event.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop' && event.dataTransfer.files[0]) loadImage(event.dataTransfer.files[0]);
  });
}

// ---------- Trabajos ----------
const STATES = { sending: 'Enviando', running: 'Generando', done: 'Listo', failed: 'Ha fallado', cancelled: 'Cancelado' };
const cards = new Map(); // id → { key, node }; no se redibuja lo que no cambia, para no cortar la reproducción

function jobCard(job) {
  const act = (text, run) => el('button', { type: 'button', textContent: text, onclick: async (event) => {
    event.target.disabled = true;
    try { await run(); await refreshJobs(); } catch (err) { error.textContent = err.message; event.target.disabled = false; }
  } });
  const busy = job.state === 'running' || job.state === 'sending';
  const media = job.state === 'done'
    ? el('video', { src: `/api/jobs/${job.id}/video`, controls: true, loop: true, playsInline: true, preload: 'metadata' })
    : el('img', { src: `/api/jobs/${job.id}/image`, alt: '' });
  const error = el('p', { className: 'error', textContent: job.error || '' });
  const actions = el('span', { className: 'actions' });
  if (job.state === 'done') actions.append(el('a', { href: `/api/jobs/${job.id}/download`, textContent: 'Descargar' }));
  if (job.state === 'running') {
    actions.append(act('Cancelar', async () => {
      const paid = job.engine === 'fal' ? ' Si ya había empezado a generarse, puede que se cobre igualmente.' : '';
      if (confirm(`¿Cancelar este vídeo?${paid}`)) await api(`jobs/${job.id}/cancel`, { method: 'POST' });
    }));
  }
  if (job.retriable) actions.append(act('Volver a consultar', () => api(`jobs/${job.id}/recheck`, { method: 'POST' })));
  if (!busy) {
    actions.append(act('Borrar', async () => {
      if (confirm('¿Borrar este vídeo y su foto de la app?')) await api(`jobs/${job.id}`, { method: 'DELETE' });
    }));
  }
  const info = el('div', {}, el('b', { textContent: job.name }),
    el('p', { className: 'note', textContent: `${busy ? job.note || STATES[job.state] : STATES[job.state]} · ${job.duration} s · ${job.engine === 'fal' ? 'API' : 'Local'}` }), error, actions);
  return el('article', { className: `job${busy ? ' busy' : ''}` }, media, info);
}

async function refreshJobs() {
  const jobs = await api('jobs');
  const ids = new Set(jobs.map((j) => j.id));
  for (const [id, card] of cards) if (!ids.has(id)) { card.node.remove(); cards.delete(id); }
  $('jobs').querySelector('.empty')?.remove();
  jobs.forEach((job, index) => {
    const key = JSON.stringify(job);
    const current = cards.get(job.id);
    if (current?.key !== key) {
      const node = jobCard(job);
      if (current) current.node.replaceWith(node);
      cards.set(job.id, { key, node });
    }
    const { node } = cards.get(job.id);
    if ($('jobs').children[index] !== node) $('jobs').insertBefore(node, $('jobs').children[index] || null);
  });
  if (!jobs.length) $('jobs').append(el('p', { className: 'note empty', textContent: 'Aquí aparecerán los vídeos que crees.' }));
}

async function loop() {
  try { await refreshJobs(); $('offline').hidden = true; } catch { $('offline').hidden = false; }
  setTimeout(loop, 2000);
}

// ---------- Ajustes ----------
function machineText() {
  const { gpu, comfy } = state.local;
  const card = comfy.gpu || gpu;
  if (!card) return 'No se ha detectado una gráfica NVIDIA. Lo práctico en este equipo es usar la API.';
  const gb = card.vramGB.toFixed(0);
  // 7,5 y no 8: el controlador suele informar algo menos de la memoria nominal.
  const verdict = card.vramGB >= 7.5
    ? 'Llega al mínimo de 8 GB que indica ComfyUI para Wan 2.2 5B.'
    : 'Se queda por debajo de los 8 GB que indica ComfyUI para Wan 2.2 5B; usa la API.';
  return `${card.name}, ${gb} GB. ${verdict} ${comfy.connected ? 'ComfyUI está abierto.' : 'ComfyUI no está abierto.'}`;
}

async function refreshLocal() {
  try { state.local = await api('local'); } catch { return; }
  $('machine').textContent = machineText();
  $('engine-note').textContent = engineNote();
}

$('open-settings').addEventListener('click', () => {
  const { hasKey, keyFromEnv, comfyUrl } = state.settings;
  $('fal-key').value = '';
  $('fal-key').disabled = keyFromEnv;
  $('fal-key').placeholder = hasKey ? 'Clave guardada (escribe para cambiarla)' : 'Pega aquí tu clave';
  $('key-note').textContent = keyFromEnv
    ? 'La clave viene de la variable de entorno FAL_KEY.'
    : 'Se guarda sin cifrar en la carpeta data de esta app y solo se envía a fal.ai.';
  $('comfy-url').value = comfyUrl;
  $('settings-error').textContent = '';
  $('machine').textContent = 'Comprobando…';
  $('settings').showModal();
  refreshLocal();
});
$('close-settings').addEventListener('click', () => $('settings').close());
$('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const body = { comfyUrl: $('comfy-url').value };
    if ($('fal-key').value.trim()) body.falKey = $('fal-key').value;
    state.settings = await api('settings', { method: 'POST', body });
    $('settings').close();
    renderForm();
    refreshLocal();
  } catch (err) {
    $('settings-error').textContent = err.message;
  }
});

// ---------- Arranque ----------
try {
  [state.catalog, state.settings] = await Promise.all([api('catalog'), api('settings')]);
  fill($('format'), state.catalog.formats.map((f) => [f, FORMAT_NAMES[f]]));
  renderForm();
  loop();
  refreshLocal();
} catch (err) {
  $('form-error').textContent = err.message;
}
