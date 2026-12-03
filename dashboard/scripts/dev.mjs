import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { backendCommand, classifyHealth, rootFromCommonDir } from './runtime.mjs';

const dashboard = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let root = process.env.OPENMONTAGE_ROOT ? resolve(process.env.OPENMONTAGE_ROOT) : resolve(dashboard, '..');
if (!process.env.OPENMONTAGE_ROOT) {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    root = rootFromCommonDir(common) || root;
  } catch { /* A non-Git installation uses its containing checkout. */ }
}
const port = Number(process.env.BACKLOT_PORT || 4750);
let backend;
let vite;
let stopping = false;

async function health() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    const body = await response.json().catch(() => null);
    return classifyHealth(response.status, body);
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'available' : 'occupied';
  }
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of [vite, backend]) {
    if (!child?.pid || child.exitCode != null) continue;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    else child.kill();
  }
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
process.on('exit', () => stop());

const state = await health();
if (state === 'occupied') {
  console.error(`Port ${port} is occupied or its health endpoint is unavailable.`);
  process.exitCode = 1;
} else {
  if (state === 'available') {
    const localPython = process.platform === 'win32' ? join(root, '.venv', 'Scripts', 'python.exe') : join(root, '.venv', 'bin', 'python');
    const python = process.env.DASHBOARD_PYTHON || (existsSync(localPython) ? localPython : 'python');
    const [command, ...args] = backendCommand(python, port);
    backend = spawn(command, args, { cwd: root, stdio: 'inherit' });
    backend.on('error', error => { console.error('Backlot failed to start:', error.message); stop(1); });
    backend.on('exit', code => { if (!stopping) { console.error('Backlot exited:', code); stop(1); } });
    let ready = false;
    for (let i = 0; i < 240 && !stopping; i++) {
      await new Promise(resolveWait => setTimeout(resolveWait, 250));
      if (await health() === 'backlot') { ready = true; break; }
    }
    if (!ready) { console.error('Backlot did not become ready. Set OPENMONTAGE_ROOT to the existing installation.'); stop(1); }
  }
  if (!stopping) {
    const viteCli = join(dashboard, 'node_modules', 'vite', 'bin', 'vite.js');
    vite = spawn(process.execPath, [viteCli, '--host', '127.0.0.1', '--strictPort'], { cwd: dashboard, stdio: 'inherit', env: { ...process.env, BACKLOT_PORT: String(port) } });
    vite.on('error', error => { console.error('Vite failed to start:', error.message); stop(1); });
    vite.on('exit', code => { if (!stopping) stop(code || 0); });
  }
}
