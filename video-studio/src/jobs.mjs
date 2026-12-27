// Ciclo de vida de un trabajo: sending → running → done | failed | cancelled
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { request } from './http.mjs';
import { getTemplate } from './templates.mjs';

const MAX_FAILURES = 60; // fallos seguidos de consulta antes de rendirse

export function createJobs({ store, engines, pollMs = 4000 }) {
  const timers = new Map();
  let closed = false;

  const update = (job, patch) => { Object.assign(job, patch); store.saveJobs(); };
  const alive = (job) => !closed && store.jobs.includes(job) && job.state === 'running';

  function schedule(job, failures = 0) {
    if (!alive(job)) return;
    const wait = Math.min(pollMs * 2 ** Math.min(failures, 4), 60_000);
    timers.set(job.id, setTimeout(() => tick(job, failures), wait));
  }

  async function download(job, url) {
    const name = `${job.id}.mp4`;
    const target = store.mediaPath(name);
    try {
      const res = await request(url, { timeout: 600_000 });
      await pipeline(Readable.fromWeb(res.body), createWriteStream(`${target}.part`));
      await rename(`${target}.part`, target);
    } catch (err) {
      await rm(`${target}.part`, { force: true });
      throw err;
    }
    return name;
  }

  async function tick(job, failures) {
    if (!alive(job)) return;
    try {
      const result = await engines[job.engine].poll(job);
      if (!alive(job)) return;
      if (result.state === 'failed') return update(job, { state: 'failed', error: result.error });
      if (result.state === 'done') {
        update(job, { note: 'Descargando' });
        const video = await download(job, result.url);
        if (!alive(job)) return void (await rm(store.mediaPath(video), { force: true }));
        return update(job, { state: 'done', video, note: '', finishedAt: Date.now() });
      }
      if (job.note !== result.note) update(job, { note: result.note });
      schedule(job);
    } catch (err) {
      if (!alive(job)) return;
      const permanent = err.status && !err.transient;
      if (permanent || failures + 1 >= MAX_FAILURES) {
        return update(job, { state: 'failed', error: err.message, retriable: true });
      }
      update(job, { note: `Reintentando la consulta: ${err.message}` });
      schedule(job, failures + 1);
    }
  }

  async function send(job, bytes, type) {
    const engine = engines[job.engine];
    try {
      const prepared = await engine.prepare(job, { bytes, type, template: getTemplate(job.template) });
      const sent = await engine.submit(job, prepared);
      update(job, { ...sent, state: 'running', note: 'Enviado' });
      schedule(job);
    } catch (err) {
      update(job, { state: 'failed', error: err.message });
    }
  }

  return {
    async create({ template, engine, model, duration, detail, format, bytes, type }) {
      const id = randomUUID();
      const image = `${id}.${type === 'image/png' ? 'png' : 'jpg'}`;
      await writeFile(store.mediaPath(image), bytes);
      const job = { id, template: template.id, name: template.name, engine, model, duration, detail, format, image, state: 'sending', note: 'Enviando', createdAt: Date.now() };
      store.addJob(job);
      send(job, bytes, type);
      return job;
    },

    async cancel(job) {
      await engines[job.engine].cancel(job);
      clearTimeout(timers.get(job.id));
      // fal.ai no garantiza detener lo que ya está en marcha: si aun así termina
      // (y se cobra), "Volver a consultar" permite recuperar el vídeo.
      if (job.state === 'running') update(job, { state: 'cancelled', note: '', retriable: job.engine === 'fal' });
    },

    // Vuelve a consultar un trabajo ya enviado, sin generar (ni pagar) otro.
    recheck(job) {
      update(job, { state: 'running', error: undefined, retriable: undefined, note: 'Consultando' });
      schedule(job);
    },

    remove(job) {
      clearTimeout(timers.get(job.id));
      store.removeJob(job);
    },

    resume() {
      for (const job of store.jobs) {
        if (job.state === 'sending') {
          update(job, { state: 'failed', error: 'La app se cerró durante el envío. Si usabas la API, revisa tu panel de uso de fal.ai antes de repetirlo.' });
        } else if (job.state === 'running') schedule(job);
      }
    },

    close() { closed = true; for (const t of timers.values()) clearTimeout(t); },
  };
}
