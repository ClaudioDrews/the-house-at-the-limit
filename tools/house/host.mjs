// The bridge host: a small HTTP server that a page the user already opened
// connects to (server-sent events in, results out) and that the harness drives
// through. Protocol version 1. Node 18+, no dependencies.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { HouseError, sameToken } from './state.mjs';

export const VERSION = 1;
export const DEFAULT_PORT = 8787;
export const DEFAULT_TIMEOUT_MS = 600000;
const MAX_BODY = 256 * 1024 * 1024;
const MAX_TIMEOUT_MS = 2147483647;
const PING_MS = 15000;

export function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const entry of list || []) if (entry.family === 'IPv4' && !entry.internal) out.push(entry.address);
  }
  return out;
}

const text = (value, max = 200) => (typeof value === 'string' && value ? value.slice(0, max) : null);
const count = (value) => { const n = Number.parseInt(value, 10); return Number.isFinite(n) ? n : null; };
const fail = (code, message, extra) => ({ ok: false, error: { code, message, ...extra } });

function pageError(error) {
  if (error && typeof error === 'object' && typeof error.code === 'string') {
    return { ...error, message: typeof error.message === 'string' ? error.message : String(error.code) };
  }
  return { code: 'failed', message: typeof error === 'string' && error ? error : 'the page reported a failure' };
}

/**
 * Starts the host. Resolves with {info, stop, stopped, pages} once it listens;
 * info is what <state>/host.json holds. log(line) never receives a query
 * string, a header or a body, so the token and the page's data stay out of it.
 */
export function startHost({ htmlPath, host, port, token, log = () => {}, onStop = () => {} }) {
  const pages = new Map();
  const lan = host === '0.0.0.0' || host === '::';
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
  if (lan) for (const ip of lanAddresses()) allowedHosts.add(ip);
  else allowedHosts.add(host.includes(':') ? `[${host}]` : host);
  const cors = { 'Access-Control-Allow-Origin': '*' };
  let closing = false;
  let stopResolve;
  const stopped = new Promise((resolve) => { stopResolve = resolve; });

  function hostAllowed(header) {
    if (typeof header !== 'string' || !header) return false;
    let name = header.toLowerCase();
    if (name.startsWith('[')) {
      const end = name.indexOf(']');
      if (end < 0) return false;
      name = name.slice(0, end + 1);
    } else {
      const colon = name.lastIndexOf(':');
      if (colon >= 0) name = name.slice(0, colon);
    }
    return allowedHosts.has(name);
  }

  // "null" is the opaque origin of a page opened from the file system. The
  // answer carries no CORS headers, so no browser page of another origin can
  // read it; the Host check is what stops DNS rebinding.
  function originAllowed(origin) {
    if (origin === undefined || origin === '' || origin === 'null') return true;
    try { return allowedHosts.has(new URL(origin).hostname.toLowerCase()); } catch { return false; }
  }

  function sendJson(res, status, body, headers = {}) {
    const data = Buffer.from(JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': data.length, ...headers });
    res.end(data);
  }

  function sendError(res, status, code, message, headers) {
    sendJson(res, status, fail(code, message), headers);
  }

  function sse(res, event, data) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let over = false;
      req.on('data', (chunk) => {
        if (over) return;
        size += chunk.length;
        if (size > MAX_BODY) {
          over = true;
          chunks.length = 0;
          req.pause(); // the caller answers 413 and then drops the connection
          reject(new HouseError('too_large', `the body is larger than ${MAX_BODY} bytes`));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => { if (!over) resolve(Buffer.concat(chunks, size)); });
      req.on('error', (e) => { if (!over) reject(e); });
    });
  }

  async function readJson(req) {
    const body = await readBody(req);
    try { return JSON.parse(body.toString('utf8')); } catch { throw new HouseError('bad_json', 'the body is not JSON'); }
  }

  function dropPage(page, reason) {
    if (pages.get(page.id) === page) pages.delete(page.id);
    for (const [id, entry] of page.pending) {
      clearTimeout(entry.timer);
      entry.settle(fail('page_gone', `${reason} before "${entry.name}" was answered`, { id }));
    }
    page.pending.clear();
    try { page.res.end(); } catch { /* already gone */ }
    log(`page ${page.id} disconnected: ${reason}`);
  }

  function settleResult(page, body) {
    const entry = page.pending.get(body.id);
    if (!entry) { log(`page ${page.id}: result #${body.id} has no command waiting, discarded`); return; }
    page.pending.delete(body.id);
    clearTimeout(entry.timer);
    if (body.ok === true) entry.settle({ id: body.id, ok: true, result: body.result === undefined ? null : body.result });
    else entry.settle({ id: body.id, ok: false, error: pageError(body.error) });
  }

  function stop(reason = 'shutdown') {
    if (closing) return stopped;
    closing = true;
    clearInterval(ping);
    onStop();
    for (const page of [...pages.values()]) {
      for (const [id, entry] of page.pending) {
        clearTimeout(entry.timer);
        entry.settle(fail('page_gone', 'the bridge is shutting down', { id }));
      }
      page.pending.clear();
      try { sse(page.res, 'bye', { reason }); page.res.end(); } catch { /* already gone */ }
    }
    pages.clear();
    server.close(() => stopResolve());
    setTimeout(() => { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); }, 300).unref();
    return stopped;
  }

  async function handle(req, res) {
    res.on('error', () => {});
    let url;
    try { url = new URL(req.url, 'http://house.invalid'); } catch { return sendError(res, 400, 'bad_request', 'malformed request URL'); }
    const path = url.pathname;
    const method = req.method;
    const noted = (status, note = '') => log(`${method} ${path} ${status}${note ? ' ' + note : ''}`);

    if (!hostAllowed(req.headers.host)) {
      return sendError(res, 403, 'forbidden_host', 'this Host header is not allowed');
    }

    if (method === 'OPTIONS') {
      if (path !== '/events' && path !== '/result') {
        return sendError(res, 403, 'forbidden', 'this endpoint does not answer CORS preflight requests');
      }
      res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': '*', 'Access-Control-Max-Age': '600' });
      noted(204);
      return res.end();
    }

    if (path === '/' || path === '/index.html') {
      if (method !== 'GET' && method !== 'HEAD') return sendError(res, 405, 'method_not_allowed', 'this path takes GET');
      let html;
      try { html = readFileSync(htmlPath); } catch { return sendError(res, 500, 'page_unavailable', `cannot read ${htmlPath}`); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Length': html.length });
      noted(200);
      return res.end(html);
    }

    if (path === '/session') {
      if (method !== 'GET') return sendError(res, 405, 'method_not_allowed', '/session takes GET');
      if (!originAllowed(req.headers.origin)) return sendError(res, 403, 'forbidden_origin', 'this Origin may not open a session');
      sendJson(res, 200, { token, version: VERSION });
      return noted(200);
    }

    if (path === '/events') {
      if (method !== 'GET') return sendError(res, 405, 'method_not_allowed', '/events takes GET', cors);
      if (!sameToken(url.searchParams.get('token'), token)) return sendError(res, 401, 'bad_token', 'the token in the query string is missing or wrong', cors);
      const id = (url.searchParams.get('page') || '').trim();
      if (!id || id.length > 200) return sendError(res, 400, 'bad_request', 'the "page" query parameter is required', cors);
      const previous = pages.get(id);
      if (previous) dropPage(previous, 'the page reconnected');
      const page = {
        id,
        label: text(url.searchParams.get('label')),
        ua: text(url.searchParams.get('ua')),
        vw: count(url.searchParams.get('vw')),
        vh: count(url.searchParams.get('vh')),
        since: new Date().toISOString(),
        lastCmdAt: null,
        lastCmd: null,
        res,
        nextId: 1,
        pending: new Map(),
      };
      pages.set(id, page);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...cors });
      res.flushHeaders();
      req.socket.setNoDelay(true);
      sse(res, 'hello', { page: id, version: VERSION });
      res.on('close', () => dropPage(page, 'the event stream closed'));
      return noted(200, `page ${id} connected`);
    }

    if (path === '/result') {
      if (method !== 'POST') return sendError(res, 405, 'method_not_allowed', '/result takes POST', cors);
      if (!sameToken(url.searchParams.get('token'), token)) return sendError(res, 401, 'bad_token', 'the token in the query string is missing or wrong', cors);
      const body = await readJson(req);
      const page = pages.get((url.searchParams.get('page') || '').trim());
      if (!page) return sendError(res, 404, 'no_page', 'no connected page has this id', cors);
      if (!body || typeof body !== 'object' || !Number.isInteger(body.id)) {
        return sendError(res, 400, 'bad_request', 'the body must be {"id":<n>,"ok":<bool>,"result":...} or {"id":<n>,"ok":false,"error":{...}}', cors);
      }
      settleResult(page, body);
      sendJson(res, 200, { ok: true }, cors);
      return noted(200, `page ${page.id} result #${body.id}`);
    }

    if (path === '/cmd') {
      if (method !== 'POST') return sendError(res, 405, 'method_not_allowed', '/cmd takes POST');
      if (!sameToken(req.headers['x-house-token'], token)) return sendError(res, 401, 'bad_token', 'the X-House-Token header is missing or wrong');
      const body = await readJson(req);
      const bad = (message) => { sendError(res, 400, 'bad_args', message); noted(400); };
      if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('the body must be a JSON object');
      const { name, page: wanted } = body;
      if (typeof name !== 'string' || !name || name.length > 200) return bad('"name" must be a command name');
      const args = body.args === undefined || body.args === null ? {} : body.args;
      if (typeof args !== 'object' || Array.isArray(args)) return bad('"args" must be an object');
      const who = text(body.who, 100) || 'harness';
      const timeout = body.timeout === undefined || body.timeout === null ? DEFAULT_TIMEOUT_MS : body.timeout;
      if (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0) return bad('"timeout" must be a positive number of milliseconds');
      let page;
      if (wanted === null || wanted === undefined) {
        const open = [...pages.values()];
        if (open.length === 0) { sendJson(res, 200, fail('no_page', 'no page is connected to the bridge')); return noted(200, 'no page'); }
        if (open.length > 1) {
          sendJson(res, 200, fail('ambiguous_page', 'several pages are connected; name one with "page"', { pages: open.map((p) => p.id) }));
          return noted(200, 'ambiguous page');
        }
        page = open[0];
      } else if (typeof wanted === 'string') {
        page = pages.get(wanted);
        if (!page) { sendJson(res, 200, fail('no_page', `no connected page has id "${wanted}"`)); return noted(200, 'no such page'); }
      } else return bad('"page" must be a page id or null');

      const id = page.nextId++;
      page.lastCmd = name;
      page.lastCmdAt = new Date().toISOString();
      const entry = { name, timer: null, settle: null };
      entry.settle = (answer) => {
        if (res.writableEnded || res.destroyed) return;
        clearTimeout(entry.timer);
        sendJson(res, 200, answer);
      };
      entry.timer = setTimeout(() => {
        page.pending.delete(id);
        entry.settle(fail('timeout', `the page did not answer "${name}" within ${timeout} ms`, { id }));
        noted(200, `page ${page.id} command #${id} ${name}: timeout`);
      }, Math.min(timeout, MAX_TIMEOUT_MS));
      page.pending.set(id, entry);
      res.on('close', () => { if (page.pending.delete(id)) clearTimeout(entry.timer); });
      sse(page.res, 'cmd', { id, name, args, who, timeout });
      return noted(200, `page ${page.id} command #${id} ${name}`);
    }

    if (path === '/pages') {
      if (method !== 'GET') return sendError(res, 405, 'method_not_allowed', '/pages takes GET');
      if (!sameToken(req.headers['x-house-token'], token)) return sendError(res, 401, 'bad_token', 'the X-House-Token header is missing or wrong');
      const list = [...pages.values()].map((p) => ({ id: p.id, label: p.label, ua: p.ua, vw: p.vw, vh: p.vh, since: p.since, lastCmdAt: p.lastCmdAt, lastCmd: p.lastCmd }));
      sendJson(res, 200, { pages: list });
      return noted(200, `${list.length} page(s)`);
    }

    if (path === '/shutdown') {
      if (method !== 'POST') return sendError(res, 405, 'method_not_allowed', '/shutdown takes POST');
      if (!sameToken(req.headers['x-house-token'], token)) return sendError(res, 401, 'bad_token', 'the X-House-Token header is missing or wrong');
      req.resume();
      sendJson(res, 200, { ok: true });
      res.on('finish', () => { noted(200, 'shutting down'); stop('shutdown'); });
      return undefined;
    }

    sendError(res, 404, 'not_found', `no such endpoint: ${path}`);
    return noted(404);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (res.headersSent) { res.destroy(); return; }
      const status = e.code === 'too_large' ? 413 : e.code === 'bad_json' ? 400 : 500;
      if (e.code === 'too_large') res.setHeader('Connection', 'close');
      sendError(res, status, e.code || 'internal', e.message);
      if (e.code === 'too_large') res.on('finish', () => req.destroy());
      log(`${req.method} ${req.url.split('?')[0]} ${status} ${e.code || 'internal'}`);
    });
  });
  // a page may post a result of up to 256 MB on a slow link
  server.requestTimeout = 0;

  const ping = setInterval(() => {
    for (const page of pages.values()) {
      try { page.res.write(': ping\n\n'); } catch { /* the close handler cleans up */ }
    }
  }, PING_MS);

  return new Promise((resolve, reject) => {
    const onError = (e) => reject(e);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      const actual = server.address().port;
      const lanUrls = lan ? lanAddresses().map((ip) => `http://${ip}:${actual}/`) : [];
      const info = {
        version: VERSION,
        pid: process.pid,
        host,
        port: actual,
        token,
        started: new Date().toISOString(),
        lan,
        urls: [`http://127.0.0.1:${actual}/`, ...lanUrls],
      };
      log(`bridge listening on ${info.urls.join(' ')} (pid ${process.pid})`);
      resolve({ info, stop, stopped, pages });
    });
  });
}
