import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { mkdtempSync, existsSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.mjs';
import { TEMPLATES } from '../src/templates.mjs';
import { MODELS, EFFECT_MODEL } from '../src/engines/fal.mjs';
import { buildGraph } from '../src/engines/comfy.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const VIDEO = Buffer.from('0123456789');

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));

// fal.ai simulado; `on` permite alterar respuestas por ruta.
async function fakeFal(t, on = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const call = { method: req.method, path: req.url, auth: req.headers.authorization, raw };
    calls.push(call);
    const base = `http://${req.headers.host}`;
    const key = req.url.startsWith('/storage') ? 'initiate' : req.url === '/put' ? 'put' : req.url === '/v.mp4' ? 'video'
      : req.url.endsWith('/status') ? 'status' : req.url.endsWith('/cancel') ? 'cancel' : req.url.includes('/requests/') ? 'result' : 'submit';
    call.key = key;
    const n = calls.filter((c) => c.key === key).length;
    const custom = on[key]?.(n, res);
    if (custom === 'handled') return;
    const [status, body] = custom || {
      initiate: [200, { upload_url: `${base}/put`, file_url: 'https://cdn/x.png' }],
      put: [200, {}], submit: [200, { request_id: 'r1' }],
      status: [200, n < 2 ? { status: 'IN_QUEUE', queue_position: 2 } : { status: 'COMPLETED' }],
      result: [200, { video: { url: `${base}/v.mp4` } }], video: [200, VIDEO], cancel: [202, { status: 'CANCELLATION_REQUESTED' }],
    }[key];
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
  });
  const url = await listen(server);
  t.after(() => server.closeAllConnections() || server.close());
  return { url, calls, count: (key) => calls.filter((c) => c.key === key).length };
}

async function start(t, fal, { dir = mkdtempSync(join(tmpdir(), 'studio-')), envKey = 'k' } = {}) {
  const app = createApp({ dataDir: dir, pollMs: 5, envKey, falOptions: { queueUrl: fal?.url, restUrl: fal?.url } });
  const url = await listen(app);
  t.after(() => app.closeAllConnections() || app.close());
  const call = async (path, method = 'GET', body, headers = {}) => {
    const res = await fetch(url + path, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const until = async (state) => {
    for (let i = 0; i < 400; i++) {
      const [job] = (await call('/api/jobs')).body;
      if (job?.state === state) return job;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail(`no llegó a ${state}: ${JSON.stringify((await call('/api/jobs')).body)}`);
  };
  return { app, url, dir, call, until };
}
const job = (extra) => ({ template: 'valla', engine: 'fal', duration: 5, image: PNG.toString('base64'), ...extra });

test('efecto por API: sube, envía una vez, descarga y sirve por rangos', async (t) => {
  const fal = await fakeFal(t);
  const s = await start(t, fal);
  assert.equal((await s.call('/api/jobs', 'POST', job())).status, 201);
  const done = await s.until('done');
  assert.equal(fal.count('submit'), 1);
  const submit = fal.calls.find((c) => c.key === 'submit');
  assert.equal(submit.path, '/fal-ai/pixverse/v5.5/effects');
  assert.equal(submit.auth, 'Key k');
  assert.deepEqual(JSON.parse(submit.raw), { effect: 'Billboard AD', image_url: 'https://cdn/x.png', duration: '5', resolution: '720p' });
  assert.equal(fal.calls.find((c) => c.key === 'status').path, '/fal-ai/pixverse/requests/r1/status');
  assert.deepEqual(fal.calls.find((c) => c.key === 'put').raw, PNG);
  assert.equal(fal.calls.find((c) => c.key === 'put').auth, undefined);
  assert.equal(fal.calls.find((c) => c.key === 'video').auth, undefined);
  const part = await fetch(`${s.url}/api/jobs/${done.id}/video`, { headers: { Range: 'bytes=2-4' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), '234');
  assert.equal((await s.call(`/api/jobs/${done.id}`, 'DELETE')).status, 200);
  assert.deepEqual(readdirSync(join(s.dir, 'media')), []);
});

test('Kling: desactiva el audio, que se cobra aparte, y añade el detalle', async (t) => {
  const fal = await fakeFal(t);
  const s = await start(t, fal);
  await s.call('/api/jobs', 'POST', job({ template: 'dron', model: 'kling-26', duration: 10, detail: 'más lento' }));
  await s.until('done');
  const input = JSON.parse(fal.calls.find((c) => c.key === 'submit').raw);
  assert.equal(input.generate_audio, false);
  assert.equal(input.duration, '10');
  assert.match(input.prompt, /más lento$/);
});

test('un envío sin respuesta no se repite y avisa del posible cobro', async (t) => {
  const fal = await fakeFal(t, { submit: (n, res) => { res.destroy(); return 'handled'; } });
  const s = await start(t, fal);
  await s.call('/api/jobs', 'POST', job());
  assert.match((await s.until('failed')).error, /panel de uso/);
  assert.equal(fal.count('submit'), 1);
});

test('los fallos temporales de consulta se reintentan', async (t) => {
  const fal = await fakeFal(t, { status: (n) => (n <= 2 ? [503, { detail: 'busy' }] : undefined), video: (n) => (n === 1 ? [500, {}] : undefined) });
  const s = await start(t, fal);
  await s.call('/api/jobs', 'POST', job());
  await s.until('done');
  assert.equal(fal.count('submit'), 1);
});

test('un rechazo del modelo llega al usuario y se puede volver a consultar sin repetir el envío', async (t) => {
  const fal = await fakeFal(t, { result: (n) => (n === 1 ? [422, { detail: [{ loc: ['body', 'image_url'], msg: 'image too small' }] }] : undefined) });
  const s = await start(t, fal);
  await s.call('/api/jobs', 'POST', job());
  const failed = await s.until('failed');
  assert.match(failed.error, /image too small/);
  assert.equal((await s.call(`/api/jobs/${failed.id}/recheck`, 'POST')).status, 200);
  await s.until('done');
  assert.equal(fal.count('submit'), 1);
});

test('cancelar detiene el trabajo', async (t) => {
  const fal = await fakeFal(t, { status: () => [200, { status: 'IN_PROGRESS' }] });
  const s = await start(t, fal);
  await s.call('/api/jobs', 'POST', job());
  const running = await s.until('running');
  assert.equal((await s.call(`/api/jobs/${running.id}`, 'DELETE')).status, 409);
  assert.equal((await s.call(`/api/jobs/${running.id}/cancel`, 'POST')).body.state, 'cancelled');
  assert.equal(fal.calls.find((c) => c.key === 'cancel').method, 'PUT');
  assert.equal((await s.call(`/api/jobs/${running.id}/recheck`, 'POST')).body.state, 'running');
});

test('al reabrir la app se retoma lo enviado y no se reenvía lo dudoso', async (t) => {
  const fal = await fakeFal(t);
  const dir = mkdtempSync(join(tmpdir(), 'studio-'));
  mkdirSync(join(dir, 'media'));
  const base = { template: 'valla', name: 'x', engine: 'fal', duration: 5, image: 'a.png' };
  writeFileSync(join(dir, 'jobs.json'), JSON.stringify([
    { ...base, id: 'aaaa', state: 'running', endpoint: 'fal-ai/pixverse/v5.5/effects', remoteId: 'r1' },
    { ...base, id: 'bbbb', state: 'sending' },
  ]));
  const s = await start(t, fal, { dir });
  await s.until('done');
  assert.equal((await s.call('/api/jobs')).body[1].state, 'failed');
  assert.equal(fal.count('submit'), 0);
});

test('valida la entrada', async (t) => {
  const s = await start(t, null);
  const bad = async (extra) => (await s.call('/api/jobs', 'POST', job(extra))).status;
  assert.equal(await bad({ image: Buffer.from('hola').toString('base64') }), 400);
  assert.equal(await bad({ duration: 60 }), 400);
  assert.equal(await bad({ template: 'nada' }), 400);
  assert.equal(await bad({ engine: 'comfy', format: 'vertical' }), 400); // efecto solo por API
  assert.equal(await bad({ template: 'dron', engine: 'comfy', format: '__proto__' }), 400);
  const noKey = await start(t, null, { envKey: '' });
  assert.match((await noKey.call('/api/jobs', 'POST', job())).body.error, /clave/);
});

test('rechaza otras webs y no revela la clave', async (t) => {
  const s = await start(t, null, { envKey: '' });
  await s.call('/api/settings', 'POST', { falKey: 'secreta' });
  assert.ok(!JSON.stringify((await s.call('/api/settings')).body).includes('secreta'));
  assert.equal((await s.call('/api/settings', 'POST', { falKey: 'x' }, { Origin: 'https://mala.example' })).status, 403);
  const status = await new Promise((r) => httpRequest(`${s.url}/api/jobs`, { headers: { Host: 'mala.example' } }, (res) => { res.resume(); r(res.statusCode); }).end());
  assert.equal(status, 403);
  assert.ok(existsSync(join(s.dir, 'config.json')));
});

test('plantillas, precios y grafo local coherentes', () => {
  for (const m of [...MODELS, EFFECT_MODEL]) for (const d of m.durations) assert.ok(m.prices[d] > 0);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
  for (const t of TEMPLATES) assert.ok(t.kind === 'effect' ? t.effect : t.prompt, t.id);
  const { inputs } = buildGraph({ prompt: 'p', image: 'i', format: 'vertical', duration: 5, seed: 1 })[55];
  assert.equal(inputs.length, 121);
});
