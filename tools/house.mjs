#!/usr/bin/env node
/**
 * Drives The House at the Limit from a command line.
 *
 *     node tools/house.mjs open --headless                      an isolated Chromium window, driven over CDP
 *     node tools/house.mjs serve --daemon                       the bridge: a page the user opened connects to it
 *     node tools/house.mjs <command> [json] [--key value ...]   a command to the current page
 *
 * Every command prints exactly one JSON document on stdout (errors too);
 * --help prints usage text instead. No dependencies: Node built-ins only.
 * The tool talks to the page and to its own loopback/LAN endpoints, and to
 * nothing else.
 */
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { bridgeCmd, bridgePages, bridgeShutdown } from './house/bridge.mjs';
import {
  Cdp, attachPage, callHarness, captureScreenshot, clearViewport, clickAt, closeWindow, findBrowser, forgetWindow, insertText,
  killWindow, launchWindow, notifyInput, openWindow, pageInfo, pageRegistry, pressKey, readWindow, reloadPage,
  requireWebSocket, setViewport, waitForHarness, withTimeout,
} from './house/cdp.mjs';
import { DEFAULT_PORT, DEFAULT_TIMEOUT_MS, startHost } from './house/host.mjs';
import {
  DEFAULT_HTML, HouseError, isToken, logsDir, pidAlive, processCmdline, readJson, removeFile, sessionToken,
  stateDir, waitGone, writeJson,
} from './house/state.mjs';

const USAGE = `The House at the Limit: command-line driver for the page's control API.

Usage
  node tools/house.mjs <command> [json] [--key value ...] [options]

Session
  open [--headless] [--url <url>] [--size 1280x800] [--label <name>] [--browser <path>] [--fresh]
        launch an isolated Chromium window and attach to its page
  serve [--port 8787] [--lan] [--html <path>] [--daemon] [--token <hex>]
        run the bridge host that a page the user already opened connects to
  pages                   every open page (the window and the bridge pages), the current one marked
  use <page>              make a page current ("window" or a bridge page id)
  status                  session state, plus the selected page's harness.status
  close [window|host|all] stop the window, the bridge host, or both (default: all)
  commands                the page's command registry
  shot <file.png> [--full]
  viewport <w>x<h> [--touch] [--scale <n>] | viewport reset
                        (stays in effect for later commands on that window)
  click <selector> | click --xy <x>,<y>
  type <text> [--selector <sel>]
  key <key> [--selector <sel>]      Space, n, Escape, ArrowLeft, Enter, F1-F12, ...
  reload                  reload the window's page and attach again
  (shot, viewport, click, type, key and reload need the own window)

Page commands
  <name> [json-object] [--key value ...] [--file <path>] [--out <file>]
        any other name is sent to the page. The JSON object and the --key pairs
        are merged (--key wins); a --key without a value is true, a value that
        parses as JSON is JSON, anything else is a string. --file sends a
        file's UTF-8 text as the "text" argument.

Options
  --page <id>     the page to drive (default: $HOUSE_PAGE, then the current page,
                  then the only open page)
  --who <label>   the label shown in the page (default: $HOUSE_WHO, then "harness")
  --timeout <s>   seconds to wait for the page (default 600)
  --out <file>    write a result that is {image: "data:image/...;base64,..."}, a string
                  or {text} to the file, instead of printing it
  --pretty        indent the JSON
  --help          this text

Output   exactly one JSON document on stdout: {"ok":true,...} or
         {"ok":false,"error":{"code":"...","message":"..."}}.
Exit     0 ok, 1 the page answered ok:false, 2 usage, 3 no session or no page,
         4 timeout, 5 transport.
State    $HOUSE_STATE_DIR, or \${XDG_STATE_HOME:-~/.local/state}/house-at-the-limit
         (token, window.json, host.json, current, logs/)
`;

const GLOBAL_VALUE = ['page', 'who', 'timeout', 'out', 'file'];
const GLOBAL_BOOL = ['pretty', 'help'];
const SESSION = {
  open: { value: ['url', 'size', 'label', 'browser'], bool: ['headless', 'fresh'] },
  serve: { value: ['port', 'html', 'token'], bool: ['lan', 'daemon'] },
  pages: {},
  status: {},
  reload: {},
  commands: {},
  use: {},
  close: {},
  shot: { bool: ['full'] },
  viewport: { value: ['scale'], bool: ['touch'] },
  click: { value: ['xy'] },
  type: { value: ['selector'] },
  key: { value: ['selector'] },
};
const MAX_TIMEOUT_MS = 2147483647;
// error codes the bridge host answers with itself (the page never sends these)
const HOST_ERRORS = new Set(['no_page', 'ambiguous_page', 'page_gone']);
// what ends a command before it is sent: the page or the session is not there
const GONE = new Set(['page_gone', 'no_page', 'no_window', 'no_session', 'no_host', 'transport']);
const EXIT = {
  timeout: 4,
  no_page: 3, no_window: 3, no_host: 3, no_session: 3,
  usage: 2, bad_args: 2, ambiguous_page: 2, no_screenshot: 2, window_only: 2, no_element: 2,
};

const usage = (message) => new HouseError('usage', message);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const reply = (doc, exit = 0) => ({ doc, exit });
const exitCode = (error) => EXIT[error && error.code] || 5;
/** The page answered ok:false: exit 1, except a timeout, which is exit 4. */
const pageExit = (answer) => (answer.ok ? 0 : answer.error && answer.error.code === 'timeout' ? 4 : 1);
const timeoutError = (name, ms) => new HouseError('timeout', `the page did not answer "${name}" within ${ms} ms`, { command: name });
const stringFlag = (value) => (typeof value === 'string' ? value : undefined);

/** argv -> the command, its positionals, its flags and (page commands) its --key pairs. */
function context(argv) {
  const name = argv[0];
  if (name === 'help' || argv.includes('--help')) return { help: true };
  if (!name || name.startsWith('-')) throw usage('a command is required; try --help');
  const spec = SESSION[name];
  const valueFlags = new Set([...GLOBAL_VALUE, ...((spec && spec.value) || [])]);
  const boolFlags = new Set([...GLOBAL_BOOL, ...((spec && spec.bool) || [])]);
  const positionals = [];
  const flags = {};
  const keyArgs = {};
  let literal = false;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (literal || !arg.startsWith('--')) { positionals.push(arg); continue; }
    if (arg === '--') { literal = true; continue; }
    let key = arg.slice(2);
    let value = true;
    const eq = key.indexOf('=');
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (valueFlags.has(key)) {
      value = argv[++i];
      if (value === undefined) throw usage(`--${key} needs a value`);
    } else if (!boolFlags.has(key) && !spec) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) value = argv[++i];
    }
    if (!key) throw usage('an option needs a name');
    if (valueFlags.has(key)) flags[key] = value;
    else if (boolFlags.has(key)) flags[key] = value !== 'false' && value !== '0';
    else if (spec) throw usage(`--${key} is not an option of "${name}"`);
    else keyArgs[key] = value;
  }
  const timeout = flags.timeout === undefined ? DEFAULT_TIMEOUT_MS / 1000 : Number(flags.timeout);
  if (!Number.isFinite(timeout) || timeout <= 0) throw usage('--timeout takes a positive number of seconds');
  const who = flags.who === undefined ? process.env.HOUSE_WHO || 'harness' : flags.who;
  if (typeof who !== 'string' || !who) throw usage('--who takes a label');
  return {
    name,
    positionals,
    flags,
    keyArgs,
    who,
    timeoutMs: Math.min(Math.round(timeout * 1000), MAX_TIMEOUT_MS),
    pretty: !!flags.pretty,
    dir: stateDir(),
  };
}

// --- what is open --------------------------------------------------------------

function readHost(dir) {
  const file = join(dir, 'host.json');
  const info = readJson(file);
  if (!info || !Number.isInteger(info.pid)) return null;
  const cmdline = processCmdline(info.pid);
  const ours = pidAlive(info.pid) && (cmdline === null || (cmdline.includes('house.mjs') && cmdline.includes('serve')));
  if (!ours) { removeFile(file); return null; }
  return info;
}

function readCurrent(dir, pages) {
  const file = join(dir, 'current');
  let id = null;
  try { id = readFileSync(file, 'utf8').trim() || null; } catch { return null; }
  if (id && pages.some((p) => p.id === id)) return id;
  removeFile(file); // the page it named is gone
  return null;
}

/** Every open page: the window (kind cdp) and the bridge pages (kind bridge). */
async function session(dir, { details = false } = {}) {
  const host = readHost(dir);
  const record = readWindow(dir);
  const pages = [];
  const targets = new Map();
  if (host) {
    let list;
    try { list = (await bridgePages(host)).pages; } catch (e) {
      throw new HouseError('transport', `the bridge host (pid ${host.pid}) is not answering: ${e.message}`);
    }
    for (const p of list || []) {
      pages.push({
        id: p.id, kind: 'bridge', label: p.label ?? null, ua: p.ua ?? null, vw: p.vw ?? null, vh: p.vh ?? null,
        since: p.since ?? null, lastCmdAt: p.lastCmdAt ?? null, lastCmd: p.lastCmd ?? null,
      });
      targets.set(p.id, { id: p.id, kind: 'bridge', host });
    }
  }
  if (record) {
    const entry = { id: 'window', kind: 'cdp', label: record.label ?? null, url: record.url, title: null };
    targets.set('window', { id: 'window', kind: 'cdp', url: record.url });
    if (details) {
      try {
        const { cdp } = await openWindow(dir);
        try { Object.assign(entry, await pageInfo(cdp, await attachPage(cdp, record.url, Date.now() + 10000, record.viewport))); }
        finally { cdp.close(); }
      } catch (e) { entry.error = e.message; }
    }
    pages.unshift(entry);
  }
  const current = readCurrent(dir, pages);
  for (const p of pages) p.current = p.id === current;
  return { host, record, pages, targets, current };
}

/** --page > $HOUSE_PAGE > the current page > the only open page. */
function pickTarget(ctx, s) {
  const explicit = stringFlag(ctx.flags.page) || process.env.HOUSE_PAGE || '';
  if (explicit) {
    const target = s.targets.get(explicit);
    if (!target) throw new HouseError('no_page', `no open page has id "${explicit}"`);
    return target;
  }
  if (s.current) return s.targets.get(s.current);
  if (s.pages.length === 1) return s.targets.get(s.pages[0].id);
  if (s.pages.length === 0) {
    throw new HouseError('no_page', 'no page is open: run "open" for a window, or "serve" and open the bridge URL');
  }
  throw new HouseError('ambiguous_page', 'several pages are open and none is selected: pass --page or run "use <page>"', { pages: s.pages.map((p) => p.id) });
}

/** HAL_HARNESS.call on the window (over CDP) or on a bridge page (over /cmd). */
async function callOn(target, name, args, ctx, timeoutMs = ctx.timeoutMs) {
  if (target.kind === 'cdp') {
    const { cdp, record } = await openWindow(ctx.dir);
    try {
      const sessionId = await attachPage(cdp, record.url, Date.now() + 10000, record.viewport);
      const meta = { who: ctx.who, via: 'cdp', timeout: timeoutMs };
      return await withTimeout(callHarness(cdp, sessionId, name, args, meta), timeoutMs, () => timeoutError(name, timeoutMs));
    } finally { cdp.close(); }
  }
  return bridgeCall(target, name, args, ctx, timeoutMs);
}

/** /cmd to a bridge page. An error the host itself produced is not the page's answer. */
async function bridgeCall(target, name, args, ctx, timeoutMs) {
  const answer = await bridgeCmd(target.host, { page: target.id, name, args, who: ctx.who, timeout: timeoutMs }, timeoutMs + 5000);
  if (answer.ok === false && HOST_ERRORS.has(answer.error && answer.error.code)) {
    const { code, message, ...extra } = answer.error;
    throw new HouseError(code, message, extra);
  }
  return answer;
}

/** The page's command registry; on a bridge page, through harness.commands. */
async function fetchRegistry(target, ctx) {
  if (target.kind === 'cdp') {
    const { cdp, record } = await openWindow(ctx.dir);
    try { return { ok: true, result: await pageRegistry(cdp, await attachPage(cdp, record.url, Date.now() + 10000, record.viewport)) }; }
    finally { cdp.close(); }
  }
  return bridgeCall(target, 'harness.commands', {}, ctx, 10000);
}

function checkKeys(registry, name, keys) {
  const command = Array.isArray(registry) ? registry.find((c) => c && c.name === name) : null;
  if (!command || !Array.isArray(command.args)) return null;
  const known = command.args.map((a) => a && a.name).filter((n) => typeof n === 'string');
  const unknown = keys.filter((k) => !known.includes(k));
  if (!unknown.length) return null;
  return new HouseError('bad_args', `unknown argument(s) for "${name}": ${unknown.join(', ')}; the command takes: ${known.join(', ') || '(none)'}`, { command: name, unknown, known });
}

/** With --out: writes an image or text result to the file and reports that. */
function applyOut(answer, out) {
  if (!answer.ok || !out) return answer;
  const result = answer.result;
  let bytes;
  if (result && typeof result === 'object' && typeof result.image === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(result.image)) {
    bytes = Buffer.from(result.image.slice(result.image.indexOf(',') + 1), 'base64');
  } else if (typeof result === 'string') bytes = Buffer.from(result, 'utf8');
  else if (result && typeof result === 'object' && typeof result.text === 'string') bytes = Buffer.from(result.text, 'utf8');
  else return answer;
  try { writeFileSync(out, bytes); } catch (e) { throw new HouseError('io_error', `cannot write ${out}: ${e.message}`); }
  return { ok: true, result: { written: out, bytes: bytes.length } };
}

async function withWindow(ctx, code, explanation, fn) {
  const target = pickTarget(ctx, await session(ctx.dir));
  if (target.kind !== 'cdp') throw new HouseError(code, explanation);
  const { cdp, record } = await openWindow(ctx.dir);
  try { return await fn(cdp, await attachPage(cdp, record.url, Date.now() + 10000, record.viewport), record); }
  finally { cdp.close(); }
}

const windowOnly = (what) => `${what} needs the own window; the selected page is a bridge page. Run "open", then "use window".`;
const one = (ctx, what) => {
  if (ctx.positionals.length !== 1 || ctx.positionals[0] === undefined) throw usage(`${what} takes exactly one argument`);
  return ctx.positionals[0];
};
const none = (ctx, what) => {
  if (ctx.positionals.length) throw usage(`${what} takes no positional arguments`);
};

// --- session commands ----------------------------------------------------------

function parseSize(value) {
  const m = /^(\d+)x(\d+)$/i.exec(String(value));
  if (!m || Number(m[1]) < 100 || Number(m[2]) < 100 || Number(m[1]) > 10000 || Number(m[2]) > 10000) {
    throw usage(`a size is <width>x<height> between 100 and 10000, not "${value}"`);
  }
  return [Number(m[1]), Number(m[2])];
}

async function cmdOpen(ctx) {
  if (ctx.positionals.length) throw usage('open takes no positional arguments');
  requireWebSocket();
  const { dir, flags } = ctx;
  // whatever can be refused is refused before an open window is closed
  const requested = stringFlag(flags.browser) || process.env.HOUSE_BROWSER;
  const browser = findBrowser(stringFlag(flags.browser));
  if (!browser) {
    if (requested) throw usage(`the browser given with --browser or HOUSE_BROWSER is not an executable file: ${requested}`);
    throw new HouseError('no_browser', 'no Chromium found; pass --browser <path>');
  }
  let url = pathToFileURL(DEFAULT_HTML).href;
  if (flags.url !== undefined) {
    try { url = new URL(String(flags.url)).href; } catch { throw usage(`--url is not a URL: ${flags.url}`); }
    if (!/^(file|https?):/.test(url)) throw usage('--url must be a file:, http: or https: URL');
  }
  if (url.startsWith('file:') && !existsSync(fileURLToPath(url))) {
    throw usage(`the page is not there: ${fileURLToPath(url)} (run "npm run build")`);
  }
  const size = parseSize(flags.size === undefined ? '1280x800' : flags.size);
  let record = readWindow(dir);
  if (record && flags.fresh) { await closeWindow(dir); record = null; }
  let launched = false;
  if (!record) {
    record = await launchWindow(dir, {
      browser,
      url,
      size,
      headless: !!flags.headless,
      label: stringFlag(flags.label) || ctx.who,
    });
    writeJson(join(dir, 'window.json'), record);
    launched = true;
  } else if (stringFlag(flags.label)) {
    record.label = flags.label;
    writeJson(join(dir, 'window.json'), record);
  }
  const deadline = Date.now() + 30000;
  let cdp = null;
  try {
    cdp = await Cdp.connect(`ws://127.0.0.1:${record.port}${record.wsPath}`, 5000);
    const sessionId = await attachPage(cdp, record.url, deadline, record.viewport);
    if (!(await waitForHarness(cdp, sessionId, deadline))) {
      throw new HouseError('no_harness', `the page did not expose HAL_HARNESS.ready within 30 s: ${record.url}`);
    }
    const meta = { who: ctx.who, via: 'cdp', timeout: ctx.timeoutMs };
    const answer = await withTimeout(callHarness(cdp, sessionId, 'harness.attach', { who: ctx.who }, meta), ctx.timeoutMs, () => timeoutError('harness.attach', ctx.timeoutMs));
    const page = { id: 'window', kind: 'cdp', ...(await pageInfo(cdp, sessionId)) };
    if (!answer.ok) return reply({ ok: false, error: answer.error, page }, pageExit(answer));
    return reply({ ok: true, page }, 0);
  } catch (e) {
    if (launched) { await killWindow(record); forgetWindow(dir, record); }
    throw e;
  } finally { if (cdp) cdp.close(); }
}

async function cmdServe(ctx) {
  if (ctx.positionals.length) throw usage('serve takes no positional arguments');
  const { dir, flags } = ctx;
  const running = readHost(dir);
  if (running) {
    try { await bridgePages(running); } catch (e) {
      throw new HouseError('transport', `the bridge host (pid ${running.pid}) is not answering: ${e.message}`);
    }
    const info = { ok: true, pid: running.pid, url: running.urls[0], lanUrls: running.urls.slice(1), running: true };
    if (flags.daemon) info.token = running.token;
    return reply(info, 0);
  }
  const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw usage('--port takes a port number');
  const html = resolve(stringFlag(flags.html) || DEFAULT_HTML);
  if (!existsSync(html)) throw usage(`the page to serve is not there: ${html}`);
  let token;
  if (flags.token === undefined) token = sessionToken(dir);
  else if (isToken(flags.token)) token = flags.token.toLowerCase();
  else throw usage('--token takes 16 to 128 hexadecimal characters');
  const host = flags.lan ? '0.0.0.0' : '127.0.0.1';

  if (flags.daemon) {
    const logPath = join(logsDir(dir), 'host.log');
    const fd = openSync(logPath, 'a', 0o600);
    const args = ['serve', '--port', String(port), '--html', html];
    if (flags.lan) args.push('--lan');
    if (flags.token !== undefined) args.push('--token', token);
    let child;
    try { child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { detached: true, stdio: ['ignore', fd, fd] }); }
    finally { closeSync(fd); }
    child.unref();
    let gone = null;
    child.once('exit', (code, signal) => { gone = code === null ? 'signal ' + signal : code; });
    const deadline = Date.now() + 10000;
    for (;;) {
      const info = readJson(join(dir, 'host.json'));
      if (info && info.pid === child.pid) {
        try {
          await bridgePages(info);
          return reply({ ok: true, pid: info.pid, url: info.urls[0], lanUrls: info.urls.slice(1), token: info.token }, 0);
        } catch { /* still starting */ }
      }
      if (gone !== null) {
        const last = readFileSync(logPath, 'utf8').trim().split('\n').pop();
        throw new HouseError('launch_failed', `the bridge host exited at once (code ${gone}): ${last || 'see ' + logPath}`);
      }
      if (Date.now() > deadline) throw new HouseError('launch_failed', `the bridge host did not start within 10 s; see ${logPath}`);
      await sleep(100);
    }
  }

  const file = join(dir, 'host.json');
  let bridge;
  try {
    bridge = await startHost({
      htmlPath: html,
      host,
      port,
      token,
      log: (line) => process.stderr.write(`[house] ${line}\n`),
      onStop: () => { const now = readJson(file); if (now && now.pid === process.pid) removeFile(file); },
    });
  } catch (e) {
    throw new HouseError(e.code === 'EADDRINUSE' ? 'port_in_use' : 'transport', `cannot start the bridge host on ${host}:${port}: ${e.message}`);
  }
  writeJson(file, bridge.info);
  const stop = () => { bridge.stop('shutdown').then(() => process.exit(0)); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdout.write(JSON.stringify({ ok: true, pid: process.pid, url: bridge.info.urls[0], lanUrls: bridge.info.urls.slice(1) }) + '\n');
  return null; // it runs until a signal arrives
}

async function cmdPages(ctx) {
  none(ctx, 'pages');
  const s = await session(ctx.dir, { details: true });
  return reply({ ok: true, pages: s.pages, current: s.current }, 0);
}

async function cmdUse(ctx) {
  const id = one(ctx, 'use');
  const s = await session(ctx.dir);
  if (!s.targets.has(id)) throw new HouseError('no_page', `no open page has id "${id}"`);
  writeFileSync(join(ctx.dir, 'current'), id + '\n', { mode: 0o600 });
  return reply({ ok: true, current: id }, 0);
}

async function cmdStatus(ctx) {
  none(ctx, 'status');
  const s = await session(ctx.dir, { details: true });
  const { host, record } = s;
  const doc = {
    ok: true,
    host: host ? { running: true, pid: host.pid, url: host.urls[0], lanUrls: host.urls.slice(1), started: host.started } : { running: false },
    window: record ? { running: true, pid: record.pid, url: record.url, headless: record.headless, started: record.started } : { running: false },
    current: s.current,
    pages: s.pages,
    page: null,
  };
  const explicit = stringFlag(ctx.flags.page) || process.env.HOUSE_PAGE || '';
  let target = null;
  try { target = pickTarget(ctx, s); } catch (e) {
    if (explicit || (e.code !== 'no_page' && e.code !== 'ambiguous_page')) throw e;
  }
  if (!target) return reply(doc, 0);
  doc.page = { id: target.id, kind: target.kind };
  let answer;
  try { answer = await callOn(target, 'harness.status', {}, ctx); } catch (e) {
    doc.ok = false;
    doc.error = { code: e.code || 'internal', message: e.message };
    return reply(doc, exitCode(doc.error));
  }
  if (!answer.ok) {
    doc.ok = false;
    doc.error = answer.error || { code: 'failed', message: 'the page reported a failure' };
    return reply(doc, pageExit(answer));
  }
  doc.page.status = answer.result;
  return reply(doc, 0);
}

async function closeHost(dir) {
  const info = readHost(dir);
  if (!info) return { closed: false };
  let asked = false;
  try { await bridgeShutdown(info); asked = true; } catch { /* not answering: fall back to a signal */ }
  if (!(await waitGone(info.pid, 3000))) {
    if (!asked && processCmdline(info.pid) === null) {
      throw new HouseError('transport', `the bridge host (pid ${info.pid}) is not answering and cannot be identified`);
    }
    process.kill(info.pid, 'SIGTERM');
    if (!(await waitGone(info.pid, 3000))) {
      process.kill(info.pid, 'SIGKILL');
      if (!(await waitGone(info.pid, 2000))) throw new HouseError('transport', `the bridge host (pid ${info.pid}) would not stop`);
    }
  }
  removeFile(join(dir, 'host.json'));
  return { closed: true };
}

async function cmdClose(ctx) {
  const what = ctx.positionals[0] || 'all';
  if (!['window', 'host', 'all'].includes(what) || ctx.positionals.length > 1) throw usage('close takes window, host or all');
  const closed = [];
  if (what !== 'host' && (await closeWindow(ctx.dir)).closed) closed.push('window');
  if (what !== 'window' && (await closeHost(ctx.dir)).closed) closed.push('host');
  removeFile(join(ctx.dir, 'current'));
  return reply({ ok: true, closed }, 0);
}

async function cmdCommands(ctx) {
  none(ctx, 'commands');
  const target = pickTarget(ctx, await session(ctx.dir));
  const registry = await fetchRegistry(target, ctx);
  if (!registry.ok) return reply({ ok: false, error: registry.error }, pageExit(registry));
  return reply({ ok: true, result: registry.result }, 0);
}

async function cmdShot(ctx) {
  const file = one(ctx, 'shot');
  const data = await withWindow(ctx, 'no_screenshot',
    'a screenshot needs the own window (CDP); a bridge page cannot be captured. Run "open", then "use window".',
    (cdp, sessionId) => captureScreenshot(cdp, sessionId, !!ctx.flags.full));
  const bytes = Buffer.from(data, 'base64');
  try { writeFileSync(file, bytes); } catch (e) { throw new HouseError('io_error', `cannot write ${file}: ${e.message}`); }
  return reply({ ok: true, result: { written: file, bytes: bytes.length } }, 0);
}

async function cmdViewport(ctx) {
  const reset = ctx.positionals[0] === 'reset';
  let view = { reset: true };
  if (!reset) {
    const [width, height] = parseSize(one(ctx, 'viewport'));
    const scale = ctx.flags.scale === undefined ? 1 : Number(ctx.flags.scale);
    if (!Number.isFinite(scale) || scale <= 0 || scale > 10) throw usage('--scale takes a number between 0 and 10');
    view = { width, height, scale, touch: !!ctx.flags.touch };
  }
  if (reset) await withWindow(ctx, 'window_only', windowOnly('viewport'), (cdp, sessionId) => clearViewport(cdp, sessionId));
  else await withWindow(ctx, 'window_only', windowOnly('viewport'), (cdp, sessionId) => setViewport(cdp, sessionId, view));
  // Emulation does not outlive the session that sets it: remember it, and
  // every later command on this window applies it again when it attaches.
  const record = readWindow(ctx.dir);
  record.viewport = reset ? null : view;
  writeJson(join(ctx.dir, 'window.json'), record);
  return reply({ ok: true, result: view }, 0);
}

async function cmdClick(ctx) {
  const selector = ctx.positionals[0];
  const xy = stringFlag(ctx.flags.xy);
  if ((selector === undefined) === (xy === undefined) || ctx.positionals.length > 1) throw usage('click takes a selector or --xy <x>,<y>');
  let point = null;
  if (xy !== undefined) {
    const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(xy);
    if (!m) throw usage('--xy takes <x>,<y>');
    point = { x: Number(m[1]), y: Number(m[2]) };
  }
  const result = await withWindow(ctx, 'window_only', windowOnly('click'), async (cdp, sessionId) => {
    await notifyInput(cdp, sessionId, 'click');
    return clickAt(cdp, sessionId, selector !== undefined ? { selector } : point);
  });
  return reply({ ok: true, result }, 0);
}

async function cmdType(ctx) {
  const text = one(ctx, 'type');
  const selector = stringFlag(ctx.flags.selector);
  const result = await withWindow(ctx, 'window_only', windowOnly('type'), async (cdp, sessionId) => {
    await notifyInput(cdp, sessionId, 'type');
    return insertText(cdp, sessionId, selector, text);
  });
  return reply({ ok: true, result }, 0);
}

async function cmdKey(ctx) {
  const key = one(ctx, 'key');
  const selector = stringFlag(ctx.flags.selector);
  const result = await withWindow(ctx, 'window_only', windowOnly('key'), async (cdp, sessionId) => {
    await notifyInput(cdp, sessionId, 'key');
    return pressKey(cdp, sessionId, selector, key);
  });
  return reply({ ok: true, result }, 0);
}

async function cmdReload(ctx) {
  none(ctx, 'reload');
  const result = await withWindow(ctx, 'window_only', windowOnly('reload'), async (cdp, sessionId) => {
    // wait for the load event of the new document: the old one still answers
    await cdp.send('Page.enable', {}, sessionId);
    const loaded = cdp.waitForEvent('Page.loadEventFired', 30000).catch(() => null);
    await reloadPage(cdp, sessionId);
    if (!(await loaded)) throw new HouseError('timeout', 'the page did not finish loading within 30 s');
    const deadline = Date.now() + 30000;
    if (!(await waitForHarness(cdp, sessionId, deadline))) {
      throw new HouseError('no_harness', 'the page did not expose HAL_HARNESS.ready within 30 s after the reload');
    }
    const meta = { who: ctx.who, via: 'cdp', timeout: ctx.timeoutMs };
    const answer = await withTimeout(callHarness(cdp, sessionId, 'harness.attach', { who: ctx.who }, meta), ctx.timeoutMs, () => timeoutError('harness.attach', ctx.timeoutMs));
    return { answer, info: await pageInfo(cdp, sessionId) };
  });
  if (!result.answer.ok) return reply({ ok: false, error: result.answer.error }, pageExit(result.answer));
  return reply({ ok: true, result: result.info }, 0);
}

// --- page commands -------------------------------------------------------------

async function cmdPage(ctx) {
  const name = ctx.name;
  if (ctx.positionals.length > 1) throw usage(`"${name}" takes at most one JSON object of arguments`);
  let args = {};
  if (ctx.positionals.length === 1) {
    try { args = JSON.parse(ctx.positionals[0]); } catch (e) { throw new HouseError('bad_args', `the arguments are not JSON: ${e.message}`); }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new HouseError('bad_args', 'the arguments must be a JSON object');
  }
  for (const [key, value] of Object.entries(ctx.keyArgs)) {
    if (value === true) { args[key] = true; continue; }
    try { args[key] = JSON.parse(value); } catch { args[key] = value; }
  }
  if (ctx.flags.file !== undefined) {
    try { args.text = readFileSync(resolve(String(ctx.flags.file)), 'utf8'); }
    catch (e) { throw usage(`cannot read --file ${ctx.flags.file}: ${e.message}`); }
  }
  const target = pickTarget(ctx, await session(ctx.dir));
  const keys = Object.keys(ctx.keyArgs);
  if (keys.length) {
    // No registry to check against (a bridge page without harness.commands): the page validates. A page that
    // went away, or a session that is not there, is not "no registry": it ends the command with its own error.
    let registry = null;
    try { registry = await fetchRegistry(target, ctx); } catch (e) { if (GONE.has(e.code)) throw e; }
    if (registry && registry.ok) {
      const bad = checkKeys(registry.result, name, keys);
      if (bad) throw bad;
    }
  }
  const answer = await callOn(target, name, args, ctx);
  return reply(applyOut(answer, stringFlag(ctx.flags.out)), pageExit(answer));
}

async function run(ctx) {
  switch (ctx.name) {
    case 'open': return cmdOpen(ctx);
    case 'serve': return cmdServe(ctx);
    case 'pages': return cmdPages(ctx);
    case 'use': return cmdUse(ctx);
    case 'status': return cmdStatus(ctx);
    case 'close': return cmdClose(ctx);
    case 'commands': return cmdCommands(ctx);
    case 'shot': return cmdShot(ctx);
    case 'viewport': return cmdViewport(ctx);
    case 'click': return cmdClick(ctx);
    case 'type': return cmdType(ctx);
    case 'key': return cmdKey(ctx);
    case 'reload': return cmdReload(ctx);
    default: return cmdPage(ctx);
  }
}

/** One document on stdout, then the exit code; nothing keeps the process alive. */
function finish(exit, text) {
  process.exitCode = exit;
  let flushed = false;
  let due = false;
  setTimeout(() => { due = true; if (flushed) process.exit(exit); }, 500).unref();
  process.stdout.write(text + '\n', () => { flushed = true; if (due) process.exit(exit); });
}

async function main() {
  process.stdout.on('error', () => {});
  let pretty = process.argv.includes('--pretty');
  let outcome;
  try {
    const ctx = context(process.argv.slice(2));
    if (ctx.help) { finish(0, USAGE); return; }
    pretty = ctx.pretty;
    outcome = await run(ctx);
  } catch (e) {
    const error = { code: e.code || 'internal', message: e.message || String(e), ...(e.extra || {}) };
    outcome = reply({ ok: false, error }, exitCode(error));
  }
  if (outcome) finish(outcome.exit, JSON.stringify(outcome.doc, null, pretty ? 2 : 0));
}

main();
