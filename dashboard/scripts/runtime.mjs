export function classifyHealth(status, body) {
  if (status == null) return 'available';
  return status === 200 && body?.ok === true && body?.app === 'backlot' ? 'backlot' : 'occupied';
}

export function backendCommand(python, port) {
  return [python, '-m', 'backlot', 'serve', '--port', String(port)];
}
import path from 'node:path';

export function rootFromCommonDir(commonDir, platform = process.platform) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  return paths.basename(commonDir).toLowerCase() === '.git' ? paths.dirname(commonDir) : null;
}

