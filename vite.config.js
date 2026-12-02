import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/tools/gearman/',
  server: {
    port: 4173,
    proxy: {
      '/tools/gearman/api': process.env.GEARMAN_DEV_API || 'http://127.0.0.1:4195',
    },
  },
  test: {
    include: ['src/**/*.test.{js,jsx}'],
  },
});
