import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { availablePort, backendCommand, classifyHealth, backendLocations, rootFromCommonDir } from './runtime.mjs';

const dashboard = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checkout = resolve(dashboard, '..');
const demo = process.argv.includes('--demo');
let commonDir;
if (!demo && !process.env.OPENMONTAGE_ROOT) {
  try {
    commonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: checkout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { /* A non-Git installation uses its containing checkout. */ }
}
const {root,projects}=demo
  ? {root:checkout,projects:join(dashboard,'demo')}
  : backendLocations(checkout,commonDir,process.env.OPENMONTAGE_ROOT ? resolve(process.env.OPENMONTAGE_ROOT) : undefined,process.env.OPENMONTAGE_PROJECTS_DIR);
const port = demo ? await availablePort() : Number(process.env.BACKLOT_PORT || 4750);
let uiPort = demo ? await availablePort() : Number(process.env.DASHBOARD_PORT || 5173);
while (demo && uiPort === port) uiPort = await availablePort();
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
if (state === 'occupied' || (demo && state !== 'available')) {
  console.error(`Port ${port} is occupied or its health endpoint is unavailable.${demo ? ' Please restart the demo.' : ''}`);
  process.exitCode = 1;
} else {
  if (state === 'available') {
    const pythonParts=process.platform === 'win32' ? ['.venv','Scripts','python.exe'] : ['.venv','bin','python'];
    const localPython=join(root,...pythonParts);
    const originalRoot=commonDir && rootFromCommonDir(commonDir);
    const originalPython=originalRoot && join(originalRoot,...pythonParts);
    const python = process.env.DASHBOARD_PYTHON || (existsSync(localPython) ? localPython : originalPython && existsSync(originalPython) ? originalPython : process.platform === 'win32' ? 'python' : 'python3');
    const [command, ...args] = backendCommand(python, port);
    backend = spawn(command, args, { cwd: root, stdio: 'inherit', env: {...process.env, ...(projects ? {OPENMONTAGE_PROJECTS_DIR:projects} : {})} });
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
    vite = spawn(process.execPath, [viteCli, '--host', '127.0.0.1', '--port', String(uiPort), '--strictPort'], { cwd: dashboard, stdio: 'inherit', env: { ...process.env, BACKLOT_PORT: String(port) } });
    if (demo) console.log(`《渡口》演示项目：http://127.0.0.1:${uiPort}/p/short-drama-demo`);
    vite.on('error', error => { console.error('Vite failed to start:', error.message); stop(1); });
    vite.on('exit', code => { if (!stopping) stop(code || 0); });
  }
}
