// The own-window transport: an isolated Chromium that the tool launches and
// drives over the Chrome DevTools Protocol. Needs Node 22+ (global WebSocket).
import { spawn } from 'node:child_process';
import { accessSync, closeSync, constants, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { HouseError, logsDir, pidAlive, processCmdline, readJson, removeFile, waitGone } from './state.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function requireWebSocket() {
  if (typeof WebSocket === 'function') return;
  throw new HouseError('node_too_old', `the own-window transport needs Node 22+ (global WebSocket); this is Node ${process.version}. Use the bridge ("serve") or a newer Node.`);
}

/** Rejects with makeError() when the promise takes longer than ms. */
export function withTimeout(promise, ms, makeError) {
  let timer;
  const guard = new Promise((_, reject) => { timer = setTimeout(() => reject(makeError()), ms); });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

/** One DevTools connection (the browser endpoint), with flat sessions. */
export class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.waiters = new Set();
    ws.addEventListener('message', (ev) => this.#onMessage(ev));
    ws.addEventListener('close', () => this.#failAll('the DevTools connection closed'));
    ws.addEventListener('error', () => this.#failAll('the DevTools connection failed'));
  }

  static connect(url, timeoutMs = 5000) {
    requireWebSocket();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { reject(new Error('timed out')); try { ws.close(); } catch { /* already gone */ } }, timeoutMs);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(new Cdp(ws)); }, { once: true });
      ws.addEventListener('error', (ev) => { clearTimeout(timer); reject(new Error(ev.message || 'connection refused')); }, { once: true });
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      try { this.ws.send(JSON.stringify(message)); } catch (e) { this.pending.delete(id); reject(e); }
    });
  }

  /** Resolves with the params of the next event called method (null on timeout). */
  waitForEvent(method, timeoutMs) {
    return new Promise((resolve) => {
      const waiter = { method, resolve: (params) => { clearTimeout(timer); this.waiters.delete(waiter); resolve(params); } };
      const timer = setTimeout(() => waiter.resolve(null), timeoutMs);
      this.waiters.add(waiter);
    });
  }

  close() {
    try { this.ws.close(); } catch { /* already gone */ }
  }

  #onMessage(ev) {
    let message;
    try { message = JSON.parse(ev.data); } catch { return; }
    if (message.method) {
      for (const waiter of [...this.waiters]) if (waiter.method === message.method) waiter.resolve(message.params || {});
      return;
    }
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    if (message.error) entry.reject(new HouseError('cdp_error', `${entry.method}: ${message.error.message}`));
    else entry.resolve(message.result || {});
  }

  #failAll(reason) {
    for (const entry of this.pending.values()) entry.reject(new HouseError('transport', reason));
    this.pending.clear();
    for (const waiter of [...this.waiters]) waiter.resolve(null);
  }
}

// --- the browser -------------------------------------------------------------

const SYSTEM_BROWSERS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/brave-browser',
  '/usr/bin/microsoft-edge',
];

function isExecutable(path) {
  try { return statSync(path).isFile() && (accessSync(path, constants.X_OK), true); } catch { return false; }
}

/** Playwright's Chromium, newest first; both the old and the current layout. */
function playwrightBrowsers() {
  const root = join(homedir(), '.cache', 'ms-playwright');
  let names;
  try { names = readdirSync(root); } catch { return []; }
  return names
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    .flatMap((name) => ['chrome-linux/chrome', 'chrome-linux64/chrome'].map((rel) => join(root, name, rel)));
}

/** --browser, then HOUSE_BROWSER (either must be usable); otherwise the known installs. */
export function findBrowser(explicit) {
  const requested = explicit || process.env.HOUSE_BROWSER;
  if (requested) return isExecutable(requested) ? requested : null;
  return [...playwrightBrowsers(), ...SYSTEM_BROWSERS].find(isExecutable) || null;
}

const windowFile = (dir) => join(dir, 'window.json');
const wsUrl = (record) => `ws://127.0.0.1:${record.port}${record.wsPath}`;

/**
 * Starts Chromium detached with a DevTools port on loopback (port 0: the
 * browser picks a free one and writes it to DevToolsActivePort) and a profile
 * of its own under the state directory.
 */
export async function launchWindow(dir, { browser, url, size, headless, label }) {
  const logPath = join(logsDir(dir), 'window.log');
  const logFd = openSync(logPath, 'a', 0o600);
  let userDataDir;
  try { userDataDir = mkdtempSync(join(dir, 'chrome-profile-')); } finally { if (!userDataDir) closeSync(logFd); }
  const args = [
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    `--window-size=${size[0]},${size[1]}`,
    // keep the browser's own background services off the network
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--no-pings',
    '--metrics-recording-only',
    // The house draws its view with WebGL. Without a GPU the browser needs its software renderer
    // (SwiftShader), which recent Chromium only allows when it is asked for; without it the page
    // does not start.
    '--enable-unsafe-swiftshader',
  ];
  if (headless) args.push('--headless');
  if (typeof process.getuid === 'function' && process.getuid() === 0) args.push('--no-sandbox');
  args.push(url);
  let child;
  try { child = spawn(browser, args, { detached: true, stdio: ['ignore', 'ignore', logFd] }); } finally { closeSync(logFd); }
  const exited = new Promise((resolve) => {
    child.once('error', (e) => resolve(`could not start the browser: ${e.message}`));
    child.once('exit', (code, signal) => resolve(`the browser exited (${signal || 'code ' + code}) before opening a DevTools port`));
  });
  const portFile = join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + 15000;
  let port = null;
  let wsPath = null;
  while (Date.now() < deadline) {
    let text = null;
    try { text = readFileSync(portFile, 'utf8'); } catch { /* not written yet */ }
    const [line, path] = (text || '').trim().split('\n');
    if (line && path) { port = Number(line); wsPath = path; break; }
    const early = await Promise.race([exited, sleep(50).then(() => null)]);
    if (early) {
      rmSync(userDataDir, { recursive: true, force: true });
      throw new HouseError('launch_failed', `${early}; see ${logPath}`);
    }
  }
  if (!port) {
    await killWindow({ pid: child.pid });
    rmSync(userDataDir, { recursive: true, force: true });
    throw new HouseError('launch_failed', `the browser did not open a DevTools port within 15 s; see ${logPath}`);
  }
  child.unref();
  return {
    version: 1,
    pid: child.pid,
    port,
    wsPath,
    userDataDir,
    browser,
    headless: !!headless,
    url,
    size,
    label: label ?? null,
    started: new Date().toISOString(),
  };
}

/** Forgets a window: drops its record and the profile the tool created for it. */
export function forgetWindow(dir, record) {
  removeFile(windowFile(dir));
  const profile = record && record.userDataDir;
  if (typeof profile === 'string' && profile.startsWith(dir + sep)) rmSync(profile, { recursive: true, force: true });
}

/** The recorded window, or null when there is none (a stale record is dropped). */
export function readWindow(dir) {
  const record = readJson(windowFile(dir));
  if (!record || !Number.isInteger(record.pid)) return null;
  if (!pidAlive(record.pid)) { forgetWindow(dir, record); return null; }
  return record;
}

export async function openWindow(dir, timeoutMs = 5000) {
  const record = readWindow(dir);
  if (!record) throw new HouseError('no_window', 'no window is open; run: node tools/house.mjs open');
  try {
    return { record, cdp: await Cdp.connect(wsUrl(record), timeoutMs) };
  } catch (e) {
    if (e.code === 'node_too_old') throw e;
    throw new HouseError('transport', `cannot reach the window's DevTools port: ${e.message}`);
  }
}

function signal(pid, sig) {
  try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch { /* already gone */ } }
}

function isOurBrowser(record) {
  const cmdline = processCmdline(record.pid);
  return cmdline !== null && cmdline.includes('--user-data-dir=' + record.userDataDir);
}

/** Makes sure the browser process is gone, by asking, then by signalling. */
export async function killWindow(record) {
  if (!pidAlive(record.pid)) return true;
  if (await waitGone(record.pid, 2000)) return true;
  signal(record.pid, 'SIGTERM');
  if (await waitGone(record.pid, 3000)) return true;
  signal(record.pid, 'SIGKILL');
  return waitGone(record.pid, 2000);
}

/** Closes the window: Browser.close, then make sure the process is gone. */
export async function closeWindow(dir) {
  const record = readJson(windowFile(dir));
  if (!record || !Number.isInteger(record.pid)) return { closed: false };
  const running = pidAlive(record.pid);
  if (running) {
    let asked = false;
    try {
      const cdp = await Cdp.connect(wsUrl(record), 3000);
      try { await cdp.send('Browser.close'); asked = true; } catch { /* closing anyway */ }
      cdp.close();
    } catch { /* not reachable: fall back to a signal */ }
    if (!(await waitGone(record.pid, 5000)) && (asked || isOurBrowser(record)) && !(await killWindow(record))) {
      throw new HouseError('transport', `the browser (pid ${record.pid}) would not stop`);
    }
  }
  forgetWindow(dir, record);
  return { closed: running };
}

// --- the page ----------------------------------------------------------------

function sameUrl(a, b) {
  const strip = (url) => { try { const u = new URL(url); u.hash = ''; return u.href; } catch { return url; } };
  return strip(a) === strip(b);
}

/**
 * Attaches to the page target that shows wantedUrl and returns its session.
 * Emulation belongs to the session that sets it, so a recorded viewport is
 * applied again on every attachment (see the viewport command).
 */
export async function attachPage(cdp, wantedUrl, deadline, viewport) {
  const relaxedAfter = Date.now() + 5000;
  for (;;) {
    const { targetInfos = [] } = await cdp.send('Target.getTargets');
    const pages = targetInfos.filter((t) => t.type === 'page');
    const target = pages.find((t) => sameUrl(t.url, wantedUrl))
      || (Date.now() > relaxedAfter ? pages.find((t) => !/^(about:|chrome:\/\/newtab)/.test(t.url)) : null);
    if (target) {
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
      if (sessionId) {
        if (viewport) await setViewport(cdp, sessionId, viewport);
        return sessionId;
      }
    }
    if (Date.now() > deadline) throw new HouseError('no_page', `the browser did not open ${wantedUrl} in time`);
    await sleep(100);
  }
}

export async function evaluate(cdp, sessionId, expression, { awaitPromise = false, userGesture = false } = {}) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture }, sessionId);
  if (result.exceptionDetails) {
    const d = result.exceptionDetails;
    throw new HouseError('page_exception', (d.exception && d.exception.description) || d.text || 'the page threw');
  }
  return result.result.value;
}

export async function waitForHarness(cdp, sessionId, deadline) {
  for (;;) {
    try {
      if (await evaluate(cdp, sessionId, 'typeof HAL_HARNESS === "object" && HAL_HARNESS !== null && HAL_HARNESS.ready === true') === true) return true;
    } catch { /* the page is still loading: try again */ }
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
}

/** HAL_HARNESS.call(name, args, meta) -> {ok, result} | {ok:false, error}. */
export async function callHarness(cdp, sessionId, name, args, meta) {
  const expression = `HAL_HARNESS.call(${JSON.stringify(name)}, ${JSON.stringify(args)}, ${JSON.stringify(meta)})`;
  const answer = await evaluate(cdp, sessionId, expression, { awaitPromise: true, userGesture: true });
  if (!answer || typeof answer !== 'object' || typeof answer.ok !== 'boolean') {
    throw new HouseError('bad_answer', `the page did not answer "${name}" with {ok, result} or {ok, error}`);
  }
  return answer;
}

export async function pageInfo(cdp, sessionId) {
  return JSON.parse(await evaluate(cdp, sessionId, 'JSON.stringify({ url: location.href, title: document.title })'));
}

export async function pageRegistry(cdp, sessionId) {
  const text = await evaluate(cdp, sessionId, 'JSON.stringify(HAL_HARNESS.commands())');
  return text === undefined ? null : JSON.parse(text);
}

/** Tells the page that harness input is coming. Never blocks the input. */
export async function notifyInput(cdp, sessionId, kind) {
  try {
    await cdp.send('Runtime.evaluate', {
      expression: `window.HAL_HARNESS && typeof HAL_HARNESS.input === 'function' && HAL_HARNESS.input(${JSON.stringify(kind)})`,
      returnByValue: true,
    }, sessionId);
  } catch { /* no hook, or the page is busy: carry on */ }
}

export async function captureScreenshot(cdp, sessionId, full) {
  const params = { format: 'png' };
  if (full) {
    const { cssContentSize: size } = await cdp.send('Page.getLayoutMetrics', {}, sessionId);
    params.captureBeyondViewport = true;
    params.clip = { x: 0, y: 0, width: Math.max(1, Math.ceil(size.width)), height: Math.max(1, Math.ceil(size.height)), scale: 1 };
  }
  const { data } = await cdp.send('Page.captureScreenshot', params, sessionId);
  return data;
}

// Not Emulation.setEmitTouchEventsForMouse: with it on, headless Chromium never
// answers Input.dispatchMouseEvent (checked on Chromium 159), so clicks hang.
// The page sees a new size at its next frame, where the media queries are evaluated and their
// change events are sent: wait for that frame, so that the command after "viewport" finds the
// layout of the new viewport. A hidden window never draws: the wait gives up after half a second.
const NEXT_FRAME = 'new Promise(done => { const t = setTimeout(() => done(false), 500); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); done(true); })); })';
async function nextFrame(cdp, sessionId) {
  try { await cdp.send('Runtime.evaluate', { expression: NEXT_FRAME, awaitPromise: true, returnByValue: true }, sessionId); }
  catch { /* the page is busy or gone: the next command waits for it anyway */ }
}

export async function setViewport(cdp, sessionId, { width, height, scale, touch }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: touch }, sessionId);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 1 : 0 }, sessionId);
  await nextFrame(cdp, sessionId);
}

export async function clearViewport(cdp, sessionId) {
  await cdp.send('Emulation.clearDeviceMetricsOverride', {}, sessionId);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId);
  await nextFrame(cdp, sessionId);
}

async function inPage(cdp, sessionId, selector, body) {
  try {
    return await evaluate(cdp, sessionId, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); ${body} })()`);
  } catch (e) {
    if (e.code === 'page_exception') throw new HouseError('bad_args', `invalid selector ${selector}: ${e.message}`);
    throw e;
  }
}

const CENTER = `
  if (!el) return null;
  const box = () => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  let at = box();
  if (at.x < 0 || at.y < 0 || at.x > innerWidth || at.y > innerHeight) { el.scrollIntoView({ block: 'center', inline: 'center' }); at = box(); }
  return at;`;

const FOCUS = 'if (!el) return null; el.focus(); return document.activeElement === el;';

// The element a key or a text goes to. An element that is hidden or disabled takes no focus, and
// the input would go nowhere: that is refused rather than typed into the void.
async function focusTarget(cdp, sessionId, selector) {
  const focused = await inPage(cdp, sessionId, selector, FOCUS);
  if (focused === null) throw new HouseError('no_element', `no element matches ${selector}`);
  if (focused !== true) throw new HouseError('no_element', `${selector} cannot take the focus (it is hidden or disabled): show it first`);
  return focused;
}

/** A real mouse click at the centre of the element, or at the coordinates. */
export async function clickAt(cdp, sessionId, { selector, x, y }) {
  if (selector !== undefined) {
    const at = await inPage(cdp, sessionId, selector, CENTER);
    if (!at) throw new HouseError('no_element', `no element matches ${selector}`);
    ({ x, y } = at);
  }
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 }, sessionId);
  return { x, y };
}

/** Focuses the selector (when given) and inserts text as real input. */
export async function insertText(cdp, sessionId, selector, text) {
  const focused = selector === undefined ? null : await focusTarget(cdp, sessionId, selector);
  await cdp.send('Input.insertText', { text }, sessionId);
  return { typed: text.length, focused };
}

const NAMED_KEYS = Object.assign(Object.create(null), {
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', vk: 9, text: '\t' },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  Delete: { key: 'Delete', code: 'Delete', vk: 46 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  Home: { key: 'Home', code: 'Home', vk: 36 },
  End: { key: 'End', code: 'End', vk: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', vk: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', vk: 34 },
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
});

export const KEY_NAMES = Object.keys(NAMED_KEYS);

function keyDefinition(name) {
  if (name === ' ') return NAMED_KEYS.Space;
  const named = NAMED_KEYS[name] || NAMED_KEYS[KEY_NAMES.find((k) => k.toLowerCase() === name.toLowerCase())];
  if (named) return named;
  if (/^F([1-9]|1[0-2])$/.test(name)) return { key: name, code: name, vk: 111 + Number(name.slice(1)) };
  if ([...name].length === 1) {
    const code = /^[a-z]$/i.test(name) ? 'Key' + name.toUpperCase() : /^\d$/.test(name) ? 'Digit' + name : '';
    const vk = /^[\x20-\x7e]$/.test(name) ? name.toUpperCase().charCodeAt(0) : 0;
    return { key: name, code, vk, text: name };
  }
  return null;
}

/** A real key press: keyDown (with text when the key types one), then keyUp. */
export async function pressKey(cdp, sessionId, selector, name) {
  const def = keyDefinition(name);
  if (!def) throw new HouseError('bad_args', `unknown key "${name}"; use a single character, F1-F12, or one of: ${KEY_NAMES.join(', ')}`);
  const focused = selector === undefined ? null : await focusTarget(cdp, sessionId, selector);
  const base = { key: def.key, code: def.code, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk, modifiers: 0 };
  if (def.text) await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, text: def.text, unmodifiedText: def.text }, sessionId);
  else await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base }, sessionId);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, sessionId);
  return { key: def.key, code: def.code, focused };
}

export async function reloadPage(cdp, sessionId) {
  await cdp.send('Page.reload', {}, sessionId);
}
