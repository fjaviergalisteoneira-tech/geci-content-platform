// Versión web (Vercel): una función sin estado. La lista de vídeos vive en el
// navegador; aquí solo se guarda la clave, que nunca sale del servidor.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createFal, buildRequest, MODELS, EFFECT_MODEL, PRICES_DATE } from './engines/fal.mjs';
import { getTemplate, publicTemplates } from './templates.mjs';
import { imageType } from './image.mjs';

const SESSION_DAYS = 30;
const MIN_PASSWORD = 12;
const COOKIE = 'estudio';
const ENDPOINTS = new Set([...MODELS, EFFECT_MODEL].map((m) => m.endpoint));

class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const json = (value, status = 200, headers = {}) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const sha = (text) => createHash('sha256').update(text).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

export function createHandler({ env = process.env, falOptions = {}, failDelayMs = 1000 } = {}) {
  const password = () => (env.APP_PASSWORD || '').trim();
  const falKey = () => (env.FAL_KEY || '').trim();
  const fal = createFal({ getKey: falKey, ...falOptions });

  // Al cambiar la contraseña se invalidan todas las sesiones.
  const sign = (expires) => createHmac('sha256', sha(password())).update(`sesion:${expires}`).digest('hex');
  const signedIn = (req) => {
    const match = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`).exec(req.headers.get('cookie') || '');
    return Boolean(match) && Number(match[1]) > Date.now() && same(match[2], sign(match[1]));
  };
  const problems = () => [
    !falKey() && 'Falta la variable FAL_KEY.',
    !password() && 'Falta la variable APP_PASSWORD.',
    password() && password().length < MIN_PASSWORD && `APP_PASSWORD debe tener al menos ${MIN_PASSWORD} caracteres.`,
  ].filter(Boolean);

  const readJson = async (req) => {
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) throw new UserError('Se esperaba JSON', 415);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new UserError('JSON no válido');
    return body;
  };
  const remoteJob = (params) => {
    const job = { endpoint: params.get('endpoint'), remoteId: params.get('id') };
    if (!ENDPOINTS.has(job.endpoint) || !/^[\w-]{1,100}$/.test(job.remoteId || '')) throw new UserError('No encontrado', 404);
    return job;
  };

  const actions = {
    'GET catalog': () => {
      const pick = ({ id, name, durations, prices, endpoint }) => ({ id, name, durations, prices, endpoint });
      return json({ templates: publicTemplates(), models: MODELS.map(pick), effectModel: pick(EFFECT_MODEL), pricesDate: PRICES_DATE });
    },
    // La subida va aparte para que el envío de pago sea instantáneo: así es más
    // difícil que Safari lo corte y se pierda el identificador del vídeo.
    'POST upload': async (req) => {
      const bytes = Buffer.from(String((await readJson(req)).image || ''), 'base64');
      const type = imageType(bytes);
      if (!type) throw new UserError('Sube una imagen JPG o PNG');
      return json({ image: await fal.upload(bytes, type) });
    },
    'POST create': async (req) => {
      const body = await readJson(req);
      const template = getTemplate(body.template);
      if (!template) throw new UserError('Elige una plantilla');
      const model = template.kind === 'effect' ? EFFECT_MODEL : MODELS.find((m) => m.id === body.model);
      if (!model) throw new UserError('Elige un modelo');
      const duration = Number(body.duration);
      if (!model.durations.includes(duration)) throw new UserError('Duración no disponible para este modelo');
      const detail = String(body.detail || '').trim();
      if (detail.length > 500) throw new UserError('El detalle admite 500 caracteres como máximo');
      const image = String(body.image || '');
      if (!image.startsWith('https://')) throw new UserError('Falta la foto');
      const sent = await fal.submit(null, buildRequest({ template, modelId: model.id, duration, detail, image }));
      return json({ endpoint: sent.endpoint, id: sent.remoteId }, 201);
    },
    'GET status': async (req, params) => {
      const { url, ...result } = await fal.poll(remoteJob(params));
      return json(result);
    },
    'POST cancel': async (req, params) => {
      await fal.cancel(remoteJob(params));
      return json({ ok: true });
    },
    // El vídeo pasa por aquí para que Safari pueda guardarlo en Fotos.
    'GET video': async (req, params) => {
      const result = await fal.poll(remoteJob(params));
      if (result.state !== 'done') throw new UserError('El vídeo no está disponible', 404);
      const range = req.headers.get('range');
      const upstream = await fetch(result.url, { headers: range ? { Range: range } : {}, signal: req.signal });
      if (!upstream.ok && upstream.status !== 416) {
        await upstream.body?.cancel();
        throw new UserError('El vídeo ya no está disponible en fal.ai', 404);
      }
      const headers = new Headers({ 'Content-Type': 'video/mp4', 'Cache-Control': 'private, max-age=3600' });
      for (const name of ['content-length', 'content-range', 'accept-ranges']) {
        if (upstream.headers.has(name)) headers.set(name, upstream.headers.get(name));
      }
      return new Response(upstream.body, { status: upstream.status, headers });
    },
  };

  return async function handler(req) {
    try {
      const params = new URL(req.url).searchParams;
      const action = `${req.method} ${params.get('action')}`;
      if (req.method === 'POST') {
        const origin = req.headers.get('origin');
        if (!URL.canParse(origin || '') || new URL(origin).host !== req.headers.get('host')) throw new UserError('Origen no permitido', 403);
      }
      const missing = problems();
      if (action === 'GET session') return json({ problems: missing, signedIn: !missing.length && signedIn(req) });
      if (missing.length) throw new UserError(missing.join(' '), 503);
      if (action === 'POST login') {
        const { password: attempt } = await readJson(req);
        if (!same(String(attempt || '').trim(), password())) {
          await new Promise((r) => setTimeout(r, failDelayMs));
          throw new UserError('Contraseña incorrecta', 403);
        }
        const expires = Date.now() + SESSION_DAYS * 86_400_000;
        return json({ ok: true }, 200, {
          'Set-Cookie': `${COOKIE}=${expires}.${sign(expires)}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`,
        });
      }
      if (!signedIn(req)) throw new UserError('Inicia sesión', 401);
      if (!Object.hasOwn(actions, action)) throw new UserError('No encontrado', 404);
      return await actions[action](req, params);
    } catch (err) {
      if (err instanceof UserError) return json({ error: err.message }, err.status);
      console.error(err.message);
      // Fallo de fal.ai: `permanent` indica al navegador que no siga consultando.
      const text = err.status === 401 || err.status === 403 ? `fal.ai ha rechazado la petición (clave o saldo): ${err.message}` : err.message;
      return json({ error: text, permanent: Boolean(err.status) && !err.transient }, 502);
    }
  };
}
