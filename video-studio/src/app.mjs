import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.mjs';
import { createJobs } from './jobs.mjs';
import { createFal, MODELS, EFFECT_MODEL, PRICES_DATE } from './engines/fal.mjs';
import { createComfy, LOCAL_MODEL, FORMATS } from './engines/comfy.mjs';
import { getTemplate, publicTemplates } from './templates.mjs';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const STATIC = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };
const MAX_BODY = 30 * 1024 * 1024;

class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const sendJson = (res, status, value) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
};

async function readJson(req) {
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new UserError('Se esperaba JSON', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new UserError('La imagen es demasiado grande', 413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new UserError('JSON no válido'); }
  if (!body || typeof body !== 'object') throw new UserError('JSON no válido');
  return body;
}

function imageType(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

// GPU NVIDIA según el controlador; null si no hay o no se puede saber.
function detectGpu() {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { timeout: 5000, windowsHide: true }, (err, out) => {
      const match = !err && /^(.*),\s*(\d+)/.exec(out.trim().split('\n')[0]);
      resolve(match ? { name: match[1], vramGB: Number(match[2]) / 1024 } : null);
    });
  });
}

async function sendMedia(req, res, path, download) {
  const { size } = await stat(path);
  const headers = { 'Content-Type': TYPES[extname(path)], 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' };
  if (download) headers['Content-Disposition'] = `attachment; filename="${download}"`;
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), end);
    } else start = Math.max(0, size - Number(range[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(status, { ...headers, 'Content-Length': end - start + 1 });
  createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res);
}

export function createApp({ dataDir, falOptions = {}, pollMs, envKey = process.env.FAL_KEY || '' }) {
  const store = createStore(dataDir);
  const getKey = () => envKey || store.config.falKey;
  const fal = createFal({ getKey, ...falOptions });
  const comfy = createComfy({ getUrl: () => store.config.comfyUrl });
  const jobs = createJobs({ store, engines: { fal, comfy }, pollMs });
  const gpu = detectGpu();

  function validateJob(body) {
    const template = getTemplate(body.template);
    if (!template) throw new UserError('Elige una plantilla');
    const { engine } = body;
    let model;
    let durations;
    let format;
    if (engine === 'fal') {
      if (!getKey()) throw new UserError('Falta la clave de fal.ai. Añádela en Ajustes.');
      const spec = template.kind === 'effect' ? EFFECT_MODEL : MODELS.find((m) => m.id === body.model);
      if (!spec) throw new UserError('Elige un modelo');
      model = spec.id;
      durations = spec.durations;
    } else if (engine === 'comfy') {
      if (template.kind === 'effect') throw new UserError('Este efecto solo existe en la API, no en el motor local.');
      if (!FORMATS.includes(body.format)) throw new UserError('Elige un formato');
      ({ id: model, durations } = LOCAL_MODEL);
      format = body.format;
    } else throw new UserError('Motor desconocido');
    const duration = Number(body.duration);
    if (!durations.includes(duration)) throw new UserError('Duración no disponible para este modelo');
    const detail = template.kind === 'prompt' ? String(body.detail || '').trim() : '';
    if (detail.length > 500) throw new UserError('El detalle admite 500 caracteres como máximo');
    const bytes = Buffer.from(String(body.image || ''), 'base64');
    const type = imageType(bytes);
    if (!type) throw new UserError('Sube una imagen JPG o PNG');
    return { template, engine, model, duration, detail, format, bytes, type };
  }

  const settings = () => ({ hasKey: Boolean(getKey()), keyFromEnv: Boolean(envKey), comfyUrl: store.config.comfyUrl });

  async function api(req, res, path) {
    const route = `${req.method} ${path}`;
    if (route === 'GET /api/catalog') {
      const pick = ({ id, name, durations, endpoint, prices }) => ({ id, name, durations, endpoint, prices });
      return sendJson(res, 200, { templates: publicTemplates(), models: MODELS.map(pick), effectModel: pick(EFFECT_MODEL), localModel: LOCAL_MODEL, pricesDate: PRICES_DATE, formats: FORMATS });
    }
    if (route === 'GET /api/settings') return sendJson(res, 200, settings());
    if (route === 'POST /api/settings') {
      const body = await readJson(req);
      const patch = {};
      if (typeof body.falKey === 'string') {
        patch.falKey = body.falKey.trim();
        if (/[^\x21-\x7e]/.test(patch.falKey)) throw new UserError('La clave contiene caracteres no válidos');
      }
      if (typeof body.comfyUrl === 'string') {
        const address = body.comfyUrl.trim();
        if (!/^https?:\/\//.test(address) || !URL.canParse(address)) throw new UserError('La dirección de ComfyUI debe empezar por http://');
        patch.comfyUrl = address;
      }
      store.saveConfig(patch);
      return sendJson(res, 200, settings());
    }
    if (route === 'GET /api/local') return sendJson(res, 200, { gpu: await gpu, comfy: await comfy.status() });
    if (route === 'GET /api/jobs') return sendJson(res, 200, store.jobs);
    if (route === 'POST /api/jobs') return sendJson(res, 201, await jobs.create(validateJob(await readJson(req))));

    const match = /^\/api\/jobs\/([\w-]+)(?:\/(\w+))?$/.exec(path);
    const job = match && store.jobs.find((j) => j.id === match[1]);
    if (!job) throw new UserError('No encontrado', 404);
    const action = `${req.method} ${match[2] || ''}`.trim();
    if (action === 'GET image') return sendMedia(req, res, store.mediaPath(job.image));
    if ((action === 'GET video' || action === 'GET download') && job.video) {
      return sendMedia(req, res, store.mediaPath(job.video), match[2] === 'download' && `${job.template}-${job.id.slice(0, 8)}.mp4`);
    }
    if (action === 'POST cancel') {
      if (job.state !== 'running') throw new UserError('Este trabajo no se puede cancelar ahora', 409);
      try { await jobs.cancel(job); } catch (err) { throw new UserError(`No se pudo cancelar: ${err.message}`, 502); }
      return sendJson(res, 200, job);
    }
    if (action === 'POST recheck') {
      if (!job.retriable || !job.remoteId) throw new UserError('Este trabajo no se puede volver a consultar', 409);
      jobs.recheck(job);
      return sendJson(res, 200, job);
    }
    if (action === 'DELETE') {
      if (job.state === 'sending' || job.state === 'running') throw new UserError('Cancela el trabajo antes de borrarlo', 409);
      jobs.remove(job);
      return sendJson(res, 200, { ok: true });
    }
    throw new UserError('No encontrado', 404);
  }

  const server = createServer(async (req, res) => {
    try {
      // Solo se atiende a la propia app: evita que otra web abierta en el navegador
      // use la clave (petición cruzada o "DNS rebinding").
      const { port } = server.address();
      const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      const { host, origin } = req.headers;
      if (!hosts.includes(host) || (origin && origin !== `http://${host}`)) throw new UserError('Origen no permitido', 403);

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'");
      const path = new URL(req.url, `http://${host}`).pathname;
      if (path.startsWith('/api/')) return await api(req, res, path);
      if (req.method !== 'GET' || !Object.hasOwn(STATIC, path)) throw new UserError('No encontrado', 404);
      const file = join(PUBLIC, STATIC[path]);
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)], 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch (err) {
      if (!err.status) console.error(err);
      if (res.headersSent) return res.destroy();
      sendJson(res, err.status || 500, { error: err.status ? err.message : 'Error interno; mira la ventana de la app' });
    }
  });
  // Al escuchar, no antes: si el puerto está ocupado, otra copia es dueña de los datos.
  server.on('listening', () => jobs.resume());
  server.on('close', () => jobs.close());
  return server;
}
