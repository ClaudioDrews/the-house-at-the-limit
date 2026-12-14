// What the command-line tool and the bridge host share: where the state
// lives, the session token, and the small files that say what is running.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const DEFAULT_HTML = join(REPO, 'index.html');

/** An error that reaches the user as {"ok":false,"error":{code,message,...}}. */
export class HouseError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'HouseError';
    this.code = code;
    this.extra = extra;
  }
}

const TOKEN = /^[0-9a-f]{16,128}$/i;
export const isToken = (value) => typeof value === 'string' && TOKEN.test(value);

/** Compares two tokens without leaking how much of the prefix matched. */
export function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The state directory, created with mode 0700 when it is not there yet. */
export function stateDir() {
  const dir = process.env.HOUSE_STATE_DIR
    ? resolve(process.env.HOUSE_STATE_DIR)
    : join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'house-at-the-limit');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function logsDir(dir) {
  const logs = join(dir, 'logs');
  if (!existsSync(logs)) mkdirSync(logs, { recursive: true, mode: 0o700 });
  return logs;
}

function readText(file) {
  try { return readFileSync(file, 'utf8').trim(); } catch { return null; }
}

/** The session token: generated once, then kept in <state>/token (mode 0600). */
export function sessionToken(dir) {
  const file = join(dir, 'token');
  const have = readText(file);
  if (isToken(have)) return have.toLowerCase();
  const fresh = randomBytes(16).toString('hex');
  try {
    writeFileSync(file, fresh, { mode: 0o600, flag: 'wx' });
    return fresh;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const raced = readText(file);
    if (isToken(raced)) return raced.toLowerCase();
    writeFileSync(file, fresh, { mode: 0o600 });
    return fresh;
  }
}

export function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** Writes a state file that only the user can read. */
export function writeJson(file, value) {
  writeFileSync(file, JSON.stringify(value) + '\n', { mode: 0o600 });
  chmodSync(file, 0o600);
}

export function removeFile(file) {
  rmSync(file, { force: true });
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** The command line of a process, or null where /proc is not available. */
export function processCmdline(pid) {
  try { return readFileSync('/proc/' + pid + '/cmdline', 'utf8'); } catch { return null; }
}

export async function waitGone(pid, ms) {
  const deadline = Date.now() + ms;
  for (;;) {
    if (!pidAlive(pid)) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
}
