// fetch con límite de tiempo y errores clasificados.
export class HttpError extends Error {
  constructor(message, { status = 0, body = null } = {}) {
    super(message);
    this.status = status; // 0 = no hubo respuesta
    this.body = body;
  }
  // Merece la pena volver a consultar: fallo de red, saturación o error del servidor.
  get transient() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

function describe(body) {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 300);
  if (typeof body.detail === 'string') return body.detail;
  if (Array.isArray(body.detail)) {
    return body.detail.map((d) => `${(d.loc || []).join('.')}: ${d.msg}`).join('; ');
  }
  if (body.error?.message) return [body.error.message, body.error.details].filter(Boolean).join(': ');
  return body.message || (typeof body.error === 'string' ? body.error : JSON.stringify(body).slice(0, 300));
}

export async function request(url, { timeout = 30_000, ...options } = {}) {
  let res;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  } catch (err) {
    const why = err.name === 'TimeoutError' ? 'tiempo de espera agotado' : err.cause?.code || err.message;
    throw new HttpError(`Sin respuesta de ${new URL(url).host} (${why})`);
  }
  if (res.ok) return res;
  const text = await res.text().catch(() => '');
  let body = text;
  try { body = JSON.parse(text); } catch { /* no era JSON */ }
  throw new HttpError(describe(body) || `HTTP ${res.status}`, { status: res.status, body });
}

export async function requestJson(url, options) {
  const res = await request(url, options);
  try {
    return await res.json();
  } catch {
    throw new HttpError(`Respuesta no válida de ${new URL(url).host}`);
  }
}
