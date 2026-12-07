import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // 每次构建换一个版本号，Service Worker 缓存名跟着变，旧缓存自动清掉
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  build: {
    target: 'es2020',
  },
});
