// Shared utilities: env loading, http fetch with retry, ffmpeg runner
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const __filename = fileURLToPath(import.meta.url);
export const __dirname = dirname(__filename);
export const ROOT = resolve(__dirname, '..');

// --- env -----------------------------------------------------------
export function loadEnv() {
  const envPath = resolve(ROOT, '.env');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    let v = trimmed.slice(eqIdx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!(k in process.env)) process.env[k] = v;
  }
}

// --- fs helpers ----------------------------------------------------
export function ensureDir(p) {
  if (!existsSync(p)) mkdirSync(p, { recursive: true });
}

// --- http with retry ----------------------------------------------
export async function httpJson(url, opts = {}, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, attempt * 800));
    }
  }
}

export async function httpDownload(url, destPath) {
  ensureDir(dirname(destPath));
  if (existsSync(destPath) && statSync(destPath).size > 1024) return destPath; // cache
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed ${res.status}: ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(destPath, buf);
  return destPath;
}

// --- ffmpeg runner ------------------------------------------------
export function runFFmpeg(args, { silent = false } = {}) {
  return new Promise((resolvep, reject) => {
    const child = spawn('ffmpeg', args, { stdio: silent ? ['ignore', 'ignore', 'pipe'] : ['ignore', 'inherit', 'inherit'] });
    let stderr = '';
    if (silent && child.stderr) child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvep();
      else reject(new Error(`ffmpeg exited with code ${code}\n${stderr.slice(-2000)}`));
    });
  });
}

export function runFFprobe(args) {
  return new Promise((resolvep, reject) => {
    const child = spawn('ffprobe', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d.toString()));
    child.stderr.on('data', (d) => (err += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvep(out.trim());
      else reject(new Error(`ffprobe exited ${code}: ${err.slice(-500)}`));
    });
  });
}

export async function probeDuration(file) {
  const out = await runFFprobe([
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file,
  ]);
  return parseFloat(out);
}

export async function probeSize(file) {
  const out = await runFFprobe([
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=s=x:p=0',
    file,
  ]);
  const [w, h] = out.split('x').map(Number);
  return { width: w, height: h };
}

// --- log -----------------------------------------------------------
export const log = {
  info: (...a) => console.log('\x1b[36m›\x1b[0m', ...a),
  ok:   (...a) => console.log('\x1b[32m✓\x1b[0m', ...a),
  warn: (...a) => console.log('\x1b[33m!\x1b[0m', ...a),
  err:  (...a) => console.log('\x1b[31m✗\x1b[0m', ...a),
  step: (...a) => console.log('\n\x1b[1m\x1b[35m▶\x1b[0m', ...a, '\x1b[0m'),
};
