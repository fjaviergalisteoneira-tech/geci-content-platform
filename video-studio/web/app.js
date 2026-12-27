const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const query = (action, job) => `/api?${new URLSearchParams({ action, ...(job && { endpoint: job.endpoint, id: job.remoteId }) })}`;

async function api(action, { body, job, post = Boolean(body) } = {}) {
  let res;
  try {
    res = await fetch(query(action, job), {
      method: post ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('Sin conexión.'), { network: true });
  }
  const data = await res.json().catch(() => ({ error: `Error del servidor (${res.status})` }));
  if (res.status === 401) showLogin();
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status, permanent: data.permanent });
  return data;
}

const state = { catalog: null, template: null, category: 'Todas', image: null, sending: false };
const template = () => state.catalog.templates.find((t) => t.id === state.template);

// ---------- Foto ----------
// Se recodifica a JPEG: la hace ligera, corrige la orientación y elimina los
// metadatos (ubicación GPS incluida) antes de que salga del teléfono.
async function loadImage(file) {
  $('form-error').textContent = '';
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    $('form-error').textContent = 'No se puede leer esa imagen. Prueba con otra.';
    return;
  }
  const { naturalWidth: width, naturalHeight: height } = img;
  const ratio = width / height;
  if (Math.min(width, height) < 300 || ratio > 2.5 || ratio < 0.4) {
    URL.revokeObjectURL(url);
    $('form-error').textContent = `La foto mide ${width}×${height}. Necesita al menos 300 px por lado y no ser más alargada de 2,5:1.`;
    return;
  }
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = el('canvas', { width: Math.round(width * scale), height: Math.round(height * scale) });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  // Vercel admite 4,5 MB por petición y base64 añade un tercio.
  let dataUrl;
  for (const quality of [0.92, 0.8, 0.6]) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length < 4_000_000) break;
  }
  state.image = dataUrl.split(',')[1];
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.8));
  URL.revokeObjectURL($('preview').src);
  $('preview').src = URL.createObjectURL(blob);
  $('preview').hidden = false;
  $('drop-text').hidden = true;
}

// ---------- Formulario ----------
function fill(select, options) {
  const previous = select.value;
  select.replaceChildren(...options.map(([value, text]) => el('option', { value, textContent: text })));
  if (options.some(([value]) => String(value) === previous)) select.value = previous;
}

function renderForm() {
  const isEffect = template()?.kind === 'effect';
  const { models, effectModel, pricesDate } = state.catalog;
  fill($('model'), isEffect ? [['', effectModel.name]] : models.map((m) => [m.id, m.name]));
  $('model').disabled = isEffect;
  const model = isEffect ? effectModel : models.find((m) => m.id === $('model').value);
  fill($('duration'), model.durations.map((d) => [d, `${d} s`]));
  $('detail-field').hidden = isEffect;
  const price = model.prices[$('duration').value].toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  $('cost').replaceChildren(`Coste aproximado: ${price} $ (tarifa a ${pricesDate}). `,
    el('a', { href: `https://fal.ai/models/${model.endpoint}`, target: '_blank', rel: 'noreferrer', textContent: 'Ver precio actual' }));
}

function renderTemplates() {
  const { templates } = state.catalog;
  const categories = ['Todas', ...new Set(templates.map((t) => t.category))];
  $('filters').replaceChildren(...categories.map((name) => {
    const button = el('button', { type: 'button', textContent: name, onclick: () => { state.category = name; renderTemplates(); } });
    button.setAttribute('aria-pressed', name === state.category);
    return button;
  }));
  $('templates').replaceChildren(...templates
    .filter((t) => state.category === 'Todas' || t.category === state.category)
    .map((t) => el('label', { className: 'template' },
      el('input', { type: 'radio', name: 'template', value: t.id, checked: t.id === state.template, onchange: () => { state.template = t.id; renderForm(); } }),
      el('b', { textContent: t.name }), el('span', { textContent: t.description }))));
}

$('create').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.sending) return;
  $('form-error').textContent = '';
  let job;
  try {
    if (!state.image) throw new Error('Elige una foto.');
    if (!state.template) throw new Error('Elige una plantilla.');
    const request = { template: state.template, model: $('model').value, duration: Number($('duration').value), detail: $('detail').value };
    const { name } = template();
    state.sending = true;
    $('submit').disabled = true;
    $('submit').textContent = 'Subiendo la foto…';
    const { image } = await api('upload', { body: { image: state.image } });
    $('submit').textContent = 'Enviando…';
    // Se anota antes de enviar: si Safari se cierra a medias, queda constancia.
    job = { key: crypto.randomUUID(), name, duration: request.duration, state: 'sending', createdAt: Date.now() };
    jobs.unshift(job);
    save();
    const sent = await api('create', { body: { ...request, image } });
    Object.assign(job, { endpoint: sent.endpoint, remoteId: sent.id, state: 'running', note: 'Enviado' });
    save();
    renderJobs();
    $('jobs').firstElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
    poll();
  } catch (err) {
    if (job) {
      Object.assign(job, { state: 'failed', error: err.network ? LOST : err.message });
      save();
      renderJobs();
    }
    $('form-error').textContent = err.network && job ? LOST : err.message;
  } finally {
    state.sending = false;
    $('submit').disabled = false;
    $('submit').textContent = 'Crear vídeo';
  }
});
$('model').addEventListener('change', renderForm);
$('duration').addEventListener('change', renderForm);
$('file').addEventListener('change', () => { const [file] = $('file').files; if (file) loadImage(file); $('file').value = ''; });

// ---------- Vídeos ----------
const LOST = 'Se cortó la conexión durante el envío. Revisa tu panel de fal.ai antes de repetirlo, por si se ha cobrado.';
const LABELS = { sending: 'Enviando', running: 'Generando', done: 'Listo', failed: 'Ha fallado', cancelled: 'Cancelado' };
let jobs = [];
try { jobs = JSON.parse(localStorage.getItem('jobs')) || []; } catch { /* lista dañada: se empieza de cero */ }
const save = () => localStorage.setItem('jobs', JSON.stringify(jobs));
const cards = new Map(); // key → { snapshot, node }; no se redibuja lo que no cambia
const pending = new Map(); // key → archivo descargado, listo para compartir

// Guardar en Fotos exige compartir justo después de un toque. Si la descarga tarda,
// iOS lo rechaza y hace falta un segundo toque.
async function saveVideo(job, button) {
  let file = pending.get(job.key);
  if (!file) {
    button.textContent = 'Preparando…';
    const res = await fetch(query('video', job));
    if (!res.ok) throw new Error((await res.json()).error);
    file = new File([await res.blob()], `video-${job.remoteId.slice(0, 8)}.mp4`, { type: 'video/mp4' });
    pending.set(job.key, file);
  }
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (err) {
      if (err.name === 'NotAllowedError') { button.textContent = 'Toca otra vez para guardar'; return; }
      if (err.name !== 'AbortError') throw err;
    }
  } else {
    const url = URL.createObjectURL(file);
    el('a', { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  pending.delete(job.key);
  button.textContent = 'Guardar vídeo';
}

function jobCard(job) {
  const error = el('p', { className: 'error', textContent: job.error || '' });
  const act = (text, run) => {
    const button = el('button', { type: 'button', textContent: text, onclick: async () => {
      button.disabled = true;
      error.textContent = '';
      try { await run(button); } catch (err) { error.textContent = err.message; button.textContent = text; }
      button.disabled = false;
    } });
    return button;
  };
  const change = (patch) => { Object.assign(job, patch); save(); renderJobs(); };
  const actions = el('div', { className: 'actions' });
  if (job.state === 'done') actions.append(act('Guardar vídeo', (button) => saveVideo(job, button)));
  if (job.state === 'running') {
    actions.append(act('Cancelar', async () => {
      if (!confirm('¿Cancelar este vídeo? Si ya había empezado a generarse, puede que se cobre igualmente.')) return;
      await api('cancel', { job, post: true });
      change({ state: 'cancelled' });
    }));
  }
  if (job.remoteId && ['failed', 'cancelled'].includes(job.state)) {
    actions.append(act('Volver a consultar', async () => { change({ state: 'running', error: '', note: 'Consultando' }); poll(); }));
  }
  if (!['running', 'sending'].includes(job.state)) {
    actions.append(act('Quitar', async () => {
      if (!confirm('¿Quitar este vídeo de la lista? No podrás recuperarlo desde aquí.')) return;
      jobs = jobs.filter((j) => j !== job);
      save();
      renderJobs();
    }));
  }
  const status = job.state === 'running' ? job.note || LABELS.running : LABELS[job.state];
  const info = el('div', {}, el('b', { textContent: job.name }),
    el('p', { className: 'note', textContent: `${status} · ${job.duration} s · ${new Date(job.createdAt).toLocaleDateString('es')}` }), error, actions);
  const card = el('article', { className: 'box job' });
  if (job.state === 'done') card.append(el('video', { src: query('video', job), controls: true, loop: true, playsInline: true, preload: 'metadata' }));
  card.append(info);
  return card;
}

function renderJobs() {
  const keys = new Set(jobs.map((j) => j.key));
  for (const [key, card] of cards) if (!keys.has(key)) { card.node.remove(); cards.delete(key); }
  $('jobs').querySelector('.empty')?.remove();
  jobs.forEach((job, index) => {
    const snapshot = JSON.stringify(job);
    const current = cards.get(job.key);
    if (current?.snapshot !== snapshot) {
      const node = jobCard(job);
      if (current) current.node.replaceWith(node);
      cards.set(job.key, { snapshot, node });
    }
    const { node } = cards.get(job.key);
    if ($('jobs').children[index] !== node) $('jobs').insertBefore(node, $('jobs').children[index] || null);
  });
  if (!jobs.length) $('jobs').append(el('p', { className: 'note empty', textContent: 'Aquí aparecerán los vídeos que crees.' }));
}

let timer;
let polling = false;
async function poll() {
  clearTimeout(timer);
  if (polling || document.hidden || $('studio').hidden) return;
  polling = true;
  await Promise.all(jobs.filter((j) => j.state === 'running').map(async (job) => {
    let patch;
    try {
      const result = await api('status', { job });
      patch = { state: result.state, note: result.note || '', error: result.error || '' };
    } catch (err) {
      patch = err.permanent ? { state: 'failed', error: err.message } : { note: 'Reintentando la consulta' };
    }
    if (job.state === 'running') Object.assign(job, patch); // pudo cancelarse entretanto
  }));
  polling = false;
  save();
  renderJobs();
  if (jobs.some((j) => j.state === 'running')) timer = setTimeout(poll, 4000);
}
document.addEventListener('visibilitychange', poll);

// ---------- Sesión ----------
function showLogin() {
  $('studio').hidden = true;
  $('login').hidden = false;
}

async function openStudio() {
  state.catalog = await api('catalog');
  $('login').hidden = true;
  $('studio').hidden = false;
  for (const job of jobs) if (job.state === 'sending') Object.assign(job, { state: 'failed', error: LOST });
  save();
  renderTemplates();
  renderForm();
  renderJobs();
  poll();
}

$('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('login-error').textContent = '';
  try {
    await api('login', { body: { password: $('password').value } });
    $('password').value = '';
    await openStudio();
  } catch (err) {
    $('login-error').textContent = err.message;
  }
});

try {
  const session = await api('session');
  if (session.problems.length) {
    $('notice').textContent = `La app aún no está configurada. ${session.problems.join(' ')}`;
    $('notice').hidden = false;
  } else if (session.signedIn) await openStudio();
  else showLogin();
} catch (err) {
  $('notice').textContent = err.message;
  $('notice').hidden = false;
}
