// Motor en la nube: API de fal.ai. Rutas y parámetros tomados del cliente oficial
// @fal-ai/client 1.11.0 (queue.js, storage.js y types/endpoints.d.ts).
import { request, requestJson, HttpError } from '../http.mjs';
import { buildPrompt } from '../templates.mjs';

const EFFECTS_ENDPOINT = 'fal-ai/pixverse/v5.5/effects';

// Precio en dólares por duración, a 720p, publicado por fal.ai en la página de cada modelo.
export const PRICES_DATE = '27/12/2026';
export const MODELS = [
  {
    id: 'seedance-fast', name: 'Seedance 1 Pro Fast', durations: [5, 10],
    // 1 $ por millón de tokens; tokens = alto × ancho × 24 fps × segundos / 1024
    prices: { 5: 0.108, 10: 0.216 },
    endpoint: 'fal-ai/bytedance/seedance/v1/pro/fast/image-to-video',
    input: ({ image, prompt, duration }) =>
      ({ image_url: image, prompt, duration: String(duration), resolution: '720p' }),
  },
  {
    id: 'kling-26', name: 'Kling 2.6 Pro (sin audio)', durations: [5, 10],
    prices: { 5: 0.35, 10: 0.7 },
    endpoint: 'fal-ai/kling-video/v2.6/pro/image-to-video',
    // generate_audio viene activado por defecto y encarece el vídeo.
    input: ({ image, prompt, duration }) =>
      ({ start_image_url: image, prompt, duration: String(duration), generate_audio: false }),
  },
];
export const EFFECT_MODEL = {
  name: 'PixVerse 5.5 Effects', endpoint: EFFECTS_ENDPOINT, durations: [5, 8, 10],
  prices: { 5: 0.267, 8: 0.533, 10: 0.587 },
};

export function buildRequest({ template, modelId, duration, detail, image }) {
  if (template.kind === 'effect') {
    return {
      endpoint: EFFECTS_ENDPOINT,
      input: { effect: template.effect, image_url: image, duration: String(duration), resolution: '720p' },
    };
  }
  const model = MODELS.find((m) => m.id === modelId);
  return { endpoint: model.endpoint, input: model.input({ image, prompt: buildPrompt(template, detail), duration }) };
}

export function createFal({ getKey, queueUrl = 'https://queue.fal.run', restUrl = 'https://rest.fal.ai' }) {
  const headers = () => ({
    Authorization: `Key ${getKey()}`, Accept: 'application/json', 'Content-Type': 'application/json',
  });
  // Estado, resultado y cancelación cuelgan de "propietario/app", sin el resto de la ruta.
  const jobUrl = (job, suffix = '') =>
    `${queueUrl}/${job.endpoint.split('/').slice(0, 2).join('/')}/requests/${encodeURIComponent(job.remoteId)}${suffix}`;

  async function upload(bytes, type) {
    const { upload_url, file_url } = await requestJson(`${restUrl}/storage/upload/initiate?storage_type=fal-cdn-v3`, {
      method: 'POST',
      // La foto caduca en los servidores de fal al cabo de un día.
      headers: { ...headers(), 'X-Fal-Object-Lifecycle': JSON.stringify({ expiration_duration_seconds: 86400 }) },
      body: JSON.stringify({ content_type: type, file_name: type === 'image/png' ? 'imagen.png' : 'imagen.jpg' }),
    });
    await request(upload_url, { method: 'PUT', headers: { 'Content-Type': type }, body: bytes, timeout: 120_000 });
    return file_url;
  }

  return {
    upload,

    async prepare(job, { bytes, type, template }) {
      const image = await upload(bytes, type);
      return buildRequest({ template, modelId: job.model, duration: job.duration, detail: job.detail, image });
    },

    // Se envía UNA sola vez: reintentar a ciegas podría cobrar dos vídeos.
    async submit(job, prepared) {
      try {
        const res = await requestJson(`${queueUrl}/${prepared.endpoint}`, {
          method: 'POST', body: JSON.stringify(prepared.input), timeout: 60_000,
          // El vídeo generado se borra de fal.ai a los 30 días.
          headers: { ...headers(), 'X-Fal-Object-Lifecycle-Preference': JSON.stringify({ expiration_duration_seconds: 30 * 86400 }) },
        });
        if (!res.request_id) throw new HttpError('fal.ai no devolvió identificador de la petición');
        return { remoteId: res.request_id, endpoint: prepared.endpoint };
      } catch (err) {
        if (err.status === 0) {
          throw new Error(`${err.message}. El envío pudo llegar a fal.ai: revisa tu panel de uso antes de repetirlo.`);
        }
        throw err;
      }
    },

    async poll(job) {
      const s = await requestJson(jobUrl(job, '/status'), { headers: headers() });
      if (s.status !== 'COMPLETED') {
        const pos = s.queue_position;
        return { state: 'running', note: s.status === 'IN_QUEUE' ? `En cola${Number.isInteger(pos) ? ` (${pos} por delante)` : ''}` : 'Generando' };
      }
      if (s.error) return { state: 'failed', error: typeof s.error === 'string' ? s.error : JSON.stringify(s.error) };
      const result = await requestJson(jobUrl(job), { headers: headers() });
      if (!result.video?.url) return { state: 'failed', error: 'fal.ai terminó sin devolver ningún vídeo' };
      return { state: 'done', url: result.video.url };
    },

    cancel: (job) => request(jobUrl(job, '/cancel'), { method: 'PUT', headers: headers() }),
  };
}
