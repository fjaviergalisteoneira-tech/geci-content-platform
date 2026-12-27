import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHandler } from '../src/web.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const PASSWORD = 'una-clave-larga';
const ENDPOINT = 'fal-ai/pixverse/v5.5/effects';

async function setup(t, { env, status = { status: 'COMPLETED' } } = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    calls.push({ method: req.method, path: req.url, headers: req.headers, raw: Buffer.concat(chunks) });
    const base = `http://${req.headers.host}`;
    if (req.url === '/v.mp4') {
      res.writeHead(req.headers.range ? 206 : 200, { 'Content-Range': 'bytes 2-4/10', 'Accept-Ranges': 'bytes' });
      return res.end('234');
    }
    const body = req.url.startsWith('/storage') ? { upload_url: `${base}/put`, file_url: 'https://cdn/x.png' }
      : req.url.endsWith('/status') ? status : req.url.includes('/requests/') ? { video: { url: `${base}/v.mp4` } } : { request_id: 'r1' };
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const handler = createHandler({ env: env || { FAL_KEY: 'secreta', APP_PASSWORD: `${PASSWORD}\n` }, falOptions: { queueUrl: url, restUrl: url }, failDelayMs: 0 });
  let cookie = '';
  const call = (action, { body, method = body ? 'POST' : 'GET', params = {}, headers = {} } = {}) =>
    handler(new Request(`https://app.test/api?${new URLSearchParams({ action, ...params })}`, {
      method, body: body && JSON.stringify(body),
      headers: { host: 'app.test', ...(method === 'POST' && { origin: 'https://app.test' }), ...(body && { 'content-type': 'application/json' }), cookie, ...headers },
    }));
  const login = async () => {
    const res = await call('login', { body: { password: PASSWORD } });
    assert.equal(res.status, 200);
    const set = res.headers.get('set-cookie');
    assert.match(set, /HttpOnly; Secure; SameSite=Strict/);
    [cookie] = set.split(';');
  };
  return { calls, call, login, setCookie: (c) => { cookie = c; }, getCookie: () => cookie };
}

test('sin configurar, o con contraseña corta, no funciona nada', async (t) => {
  for (const env of [{}, { FAL_KEY: 'k' }, { FAL_KEY: 'k', APP_PASSWORD: 'corta' }]) {
    const s = await setup(t, { env });
    assert.ok((await (await s.call('session')).json()).problems.length);
    assert.equal((await s.call('login', { body: { password: env.APP_PASSWORD || '' } })).status, 503);
    assert.equal((await s.call('catalog')).status, 503);
  }
});

test('sin sesión válida no se llega a fal.ai', async (t) => {
  const s = await setup(t);
  assert.equal((await s.call('login', { body: { password: 'otra' } })).status, 403);
  const attempts = async () => [
    await s.call('catalog'), await s.call('upload', { body: { image: PNG.toString('base64') } }),
    await s.call('create', { body: { template: 'valla', duration: 5, image: 'https://cdn/x.png' } }),
    await s.call('status', { params: { endpoint: ENDPOINT, id: 'r1' } }), await s.call('video', { params: { endpoint: ENDPOINT, id: 'r1' } }),
    await s.call('cancel', { method: 'POST', params: { endpoint: ENDPOINT, id: 'r1' } }),
  ].map((r) => r.status);
  assert.deepEqual(await attempts(), Array(6).fill(401));
  await s.login();
  const [expires, mac] = s.getCookie().replace('estudio=', '').split('.');
  s.setCookie(`estudio=${Number(expires) + 1}.${mac}`); // caducidad manipulada
  assert.deepEqual(await attempts(), Array(6).fill(401));
  assert.equal(s.calls.length, 0);
});

test('recorrido completo: subir, crear, consultar y ver por rangos', async (t) => {
  const s = await setup(t);
  await s.login();
  const catalog = await (await s.call('catalog')).text();
  assert.ok(!catalog.includes('secreta'));
  const { image } = await (await s.call('upload', { body: { image: PNG.toString('base64') } })).json();
  const res = await s.call('create', { body: { template: 'valla', duration: 5, image } });
  assert.equal(res.status, 201);
  const job = await res.json();
  assert.deepEqual(job, { endpoint: ENDPOINT, id: 'r1' });
  const submit = s.calls.find((c) => c.path === `/${ENDPOINT}`);
  assert.equal(submit.headers.authorization, 'Key secreta');
  assert.equal(JSON.parse(submit.raw).effect, 'Billboard AD');
  assert.deepEqual(await (await s.call('status', { params: job })).json(), { state: 'done' });
  const video = await s.call('video', { params: job, headers: { range: 'bytes=2-4' } });
  assert.equal(video.status, 206);
  assert.equal(video.headers.get('content-range'), 'bytes 2-4/10');
  assert.equal(await video.text(), '234');
  assert.equal(s.calls.find((c) => c.path === '/v.mp4').headers.authorization, undefined);
});

test('rechaza otros orígenes, modelos ajenos y datos no válidos', async (t) => {
  const s = await setup(t);
  await s.login();
  const body = { template: 'valla', duration: 5, image: 'https://cdn/x.png' };
  assert.equal((await s.call('create', { body, headers: { origin: 'https://mala.test' } })).status, 403);
  assert.equal((await s.call('create', { body, headers: { origin: 'null' } })).status, 403);
  assert.equal((await s.call('create', { body: { ...body, duration: 99 } })).status, 400);
  assert.equal((await s.call('upload', { body: { image: 'aG9sYQ==' } })).status, 400);
  assert.equal((await s.call('status', { params: { endpoint: 'otra/app', id: 'r1' } })).status, 404);
  assert.equal((await s.call('status', { params: { endpoint: ENDPOINT, id: '../x' } })).status, 404);
  assert.equal((await s.call('constructor')).status, 404);
  assert.equal(s.calls.length, 0);
});
