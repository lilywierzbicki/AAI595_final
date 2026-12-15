import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@shared': path.resolve(__dirname, '../shared') } },
  server: {
    port: 5173,
    strictPort: !process.env.API_TARGET,
    fs: { allow: [path.resolve(__dirname), path.resolve(__dirname, '../shared'), path.resolve(__dirname, '../assets')] },
    proxy: { '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:8010', changeOrigin: false } },
  },
  preview: { proxy: { '/api': { target: 'http://127.0.0.1:8010' } } },
  worker: { format: 'es' },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1500,
    rollupOptions: { output: { manualChunks: { three: ['three'], r3f: ['@react-three/fiber', '@react-three/drei'] } } },
  },
});
