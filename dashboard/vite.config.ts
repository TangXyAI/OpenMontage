import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { resourceContractPlugin } from './scripts/resource-contract-vite.mjs';

const target = `http://127.0.0.1:${process.env.BACKLOT_PORT || '4750'}`;
const boardPath = fileURLToPath(new URL('./src/board/',import.meta.url)).replaceAll('\\','/');
export default defineConfig({
  plugins: [resourceContractPlugin(boardPath), react(), tailwindcss()],
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true,
    fs: { allow: [fileURLToPath(new URL('.', import.meta.url)), fileURLToPath(new URL('../skills/short-drama/upstream/novel-staging/scripts/', import.meta.url)), fileURLToPath(new URL('../skills/short-drama/upstream/novel-outline/scripts/', import.meta.url)), fileURLToPath(new URL('../skills/short-drama/upstream/semantic-review.mjs', import.meta.url))] },
    proxy: Object.fromEntries(['/api', '/media', '/thumb'].map(path => [path, { target, changeOrigin: true }])),
  },
});
