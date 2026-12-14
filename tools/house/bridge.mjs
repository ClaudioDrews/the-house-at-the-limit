// The harness side of the bridge: the HTTP calls the command-line tool makes
// to the bridge host (see host.mjs for the protocol).
import { HouseError } from './state.mjs';

export function baseUrl(info) {
  const address = info.host === '0.0.0.0' || info.host === '::' ? '127.0.0.1' : info.host;
  return `http://${address.includes(':') ? '[' + address + ']' : address}:${info.port}`;
}

async function request(info, method, path, { body, timeoutMs = 10000 } = {}) {
  const headers = { 'X-House-Token': info.token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(baseUrl(info) + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new HouseError('timeout', `the bridge host did not answer ${method} ${path} within ${timeoutMs} ms`);
    }
    const why = (e.cause && (e.cause.code || e.cause.message)) || e.message;
    throw new HouseError('transport', `cannot reach the bridge host at ${baseUrl(info)}: ${why}`);
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON: reported below */ }
  if (!res.ok || data === null) {
    const error = data && data.error;
    throw new HouseError((error && error.code) || `http_${res.status}`, (error && error.message) || `the bridge host answered ${res.status} to ${method} ${path}`);
  }
  return data;
}

export function bridgePages(info) {
  return request(info, 'GET', '/pages');
}

export function bridgeShutdown(info) {
  return request(info, 'POST', '/shutdown', { body: {} });
}

/** Sends a command to a bridge page and returns the page's {ok, result}|{ok, error}. */
export async function bridgeCmd(info, payload, timeoutMs) {
  const { id, ...answer } = await request(info, 'POST', '/cmd', { body: payload, timeoutMs });
  return answer;
}
