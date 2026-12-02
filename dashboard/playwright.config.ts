import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = Number(process.env.DASHBOARD_TEST_PORT || 4167);
export default defineConfig({
  testDir: './tests', timeout: 20000, fullyParallel: false,
  use: {baseURL:`http://127.0.0.1:${port}`, headless:true, launchOptions:{executablePath:process.env.DASHBOARD_BROWSER_PATH || (process.platform==='win32' && existsSync(edge) ? edge : undefined)}},
  webServer:{command:`npx vite --host 127.0.0.1 --port ${port} --strictPort`,url:`http://127.0.0.1:${port}`,reuseExistingServer:false,timeout:60000},
});
