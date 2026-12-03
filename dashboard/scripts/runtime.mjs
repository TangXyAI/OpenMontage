export function classifyHealth(status, body) {
  if (status == null) return 'available';
  return status === 200 && body?.ok === true && body?.app === 'backlot' ? 'backlot' : 'occupied';
}

export function backendCommand(python, port) {
  return [python, '-m', 'backlot', 'serve', '--port', String(port)];
}
import path from 'node:path';
import { createServer } from 'node:net';

export function rootFromCommonDir(commonDir, platform = process.platform) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  return paths.basename(commonDir).toLowerCase() === '.git' ? paths.dirname(commonDir) : null;
}

export function backendLocations(checkout, commonDir, explicitRoot, explicitProjects) {
  const root=explicitRoot || checkout;
  const original=commonDir ? rootFromCommonDir(commonDir) : null;
  const projects=explicitProjects || (!explicitRoot && original && path.resolve(original)!==path.resolve(checkout) ? path.join(original,'projects') : undefined);
  return {root,projects};
}

export function availablePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('无法选择本地端口'));
        return;
      }
      server.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}

