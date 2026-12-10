import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react()],
    server: {
      proxy: env.PROXY_TARGET
        ? { '/api': { target: env.PROXY_TARGET, changeOrigin: true, secure: true } }
        : undefined,
    },
  };
});
