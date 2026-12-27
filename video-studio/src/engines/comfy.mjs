// Motor local: ComfyUI con Wan 2.2 TI2V-5B. El grafo reproduce la plantilla oficial
// "video_wan2_2_5B_ti2v" de Comfy-Org/workflow_templates.
import { requestJson, request } from '../http.mjs';
import { buildPrompt } from '../templates.mjs';

export const LOCAL_MODEL = { id: 'wan22-5b', name: 'Wan 2.2 5B', durations: [3, 5] };
export const MODEL_FILES = {
  UNETLoader: ['unet_name', 'wan2.2_ti2v_5B_fp16.safetensors', 'diffusion_models'],
  CLIPLoader: ['clip_name', 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', 'text_encoders'],
  VAELoader: ['vae_name', 'wan2.2_vae.safetensors', 'vae'],
};
const SIZES = { horizontal: [1280, 704], vertical: [704, 1280], cuadrado: [960, 960] };
export const FORMATS = Object.keys(SIZES);
const FPS = 24;
const NEGATIVE = '色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走';

export function buildGraph({ prompt, image, format, duration, seed }) {
  const [width, height] = SIZES[format];
  const node = (class_type, inputs) => ({ class_type, inputs });
  return {
    37: node('UNETLoader', { unet_name: MODEL_FILES.UNETLoader[1], weight_dtype: 'default' }),
    38: node('CLIPLoader', { clip_name: MODEL_FILES.CLIPLoader[1], type: 'wan', device: 'default' }),
    39: node('VAELoader', { vae_name: MODEL_FILES.VAELoader[1] }),
    56: node('LoadImage', { image }),
    6: node('CLIPTextEncode', { text: prompt, clip: ['38', 0] }),
    7: node('CLIPTextEncode', { text: NEGATIVE, clip: ['38', 0] }),
    48: node('ModelSamplingSD3', { shift: 8, model: ['37', 0] }),
    // La duración en fotogramas debe ser 4n+1.
    55: node('Wan22ImageToVideoLatent', { width, height, length: duration * FPS + 1, batch_size: 1, vae: ['39', 0], start_image: ['56', 0] }),
    3: node('KSampler', {
      seed, steps: 20, cfg: 5, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1,
      model: ['48', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['55', 0],
    }),
    8: node('VAEDecode', { samples: ['3', 0], vae: ['39', 0] }),
    57: node('CreateVideo', { images: ['8', 0], fps: FPS }),
    // "codec" es la forma antigua de SaveVideo; "format.codec", la actual.
    58: node('SaveVideo', { video: ['57', 0], filename_prefix: 'video/geci', format: 'mp4', codec: 'h264', 'format.codec': 'h264' }),
  };
}

function findVideo(outputs = {}) {
  for (const out of Object.values(outputs)) {
    for (const list of Object.values(out)) {
      const hit = Array.isArray(list) && list.find((f) => /\.(mp4|webm|mov|mkv)$/i.test(f?.filename || ''));
      if (hit) return hit;
    }
  }
  return null;
}

export function createComfy({ getUrl }) {
  const url = (path) => `${getUrl().replace(/\/+$/, '')}/api${path}`;
  const json = { 'Content-Type': 'application/json' };

  async function inQueue(id) {
    const q = await requestJson(url('/queue'));
    const has = (list) => (list || []).some((item) => item[1] === id);
    return { running: has(q.queue_running), pending: has(q.queue_pending) };
  }

  return {
    // Comprueba conexión, VRAM y que estén los tres archivos del modelo.
    async status() {
      let stats;
      try {
        stats = await requestJson(url('/system_stats'), { timeout: 3000 });
      } catch {
        return { connected: false };
      }
      const missing = [];
      await Promise.all(Object.entries(MODEL_FILES).map(async ([cls, [field, file, folder]]) => {
        try {
          const info = await requestJson(url(`/object_info/${cls}`), { timeout: 10_000 });
          const spec = info[cls].input.required[field];
          const options = Array.isArray(spec[0]) ? spec[0] : spec[1]?.options || [];
          if (!options.includes(file)) missing.push(`${folder}/${file}`);
        } catch {
          missing.push(`${folder}/${file}`);
        }
      }));
      const gpu = (stats.devices || []).find((d) => d.type !== 'cpu');
      return { connected: true, missing: missing.sort(), gpu: gpu ? { name: gpu.name, vramGB: gpu.vram_total / 2 ** 30 } : null };
    },

    async prepare(job, { bytes, type, template }) {
      const form = new FormData();
      const name = `geci-${job.id}.${type === 'image/png' ? 'png' : 'jpg'}`;
      form.append('image', new Blob([bytes], { type }), name);
      const up = await requestJson(url('/upload/image'), { method: 'POST', body: form });
      return buildGraph({
        prompt: buildPrompt(template, job.detail), format: job.format, duration: job.duration,
        image: up.subfolder ? `${up.subfolder}/${up.name}` : up.name,
        seed: Math.floor(Math.random() * 2 ** 48),
      });
    },

    async submit(job, graph) {
      const res = await requestJson(url('/prompt'), { method: 'POST', headers: json, body: JSON.stringify({ prompt: graph }) });
      return { remoteId: res.prompt_id };
    },

    async poll(job) {
      // La cola se mira antes que el historial: si acaba entre medias, estará en el historial.
      const q = await inQueue(job.remoteId);
      const entry = (await requestJson(url(`/history/${job.remoteId}`)))[job.remoteId];
      if (!entry) {
        if (q.running) return { state: 'running', note: 'Generando en tu GPU' };
        if (q.pending) return { state: 'running', note: 'En cola en ComfyUI' };
        return { state: 'failed', error: 'ComfyUI ya no tiene este trabajo (¿se ha reiniciado?)' };
      }
      if (entry.status?.status_str === 'error') {
        const msg = (entry.status.messages || []).find(([type]) => type === 'execution_error')?.[1];
        return { state: 'failed', error: msg ? `${msg.node_type}: ${msg.exception_message}`.trim() : 'ComfyUI interrumpió la generación' };
      }
      const file = findVideo(entry.outputs);
      if (!file) return { state: 'failed', error: 'ComfyUI terminó sin guardar ningún vídeo' };
      const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' });
      return { state: 'done', url: url(`/view?${query}`) };
    },

    async cancel(job) {
      try {
        await request(url('/queue'), { method: 'POST', headers: json, body: JSON.stringify({ delete: [job.remoteId] }) });
        // Solo se interrumpe si lo que corre es nuestro trabajo.
        if ((await inQueue(job.remoteId)).running) {
          await request(url('/interrupt'), { method: 'POST', headers: json, body: JSON.stringify({ prompt_id: job.remoteId }) });
        }
      } catch (err) {
        if (err.status !== 0) throw err; // con ComfyUI cerrado ya no hay nada que cancelar
      }
    },
  };
}
