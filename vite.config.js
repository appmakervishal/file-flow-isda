import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => ({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        send: path.resolve(__dirname, 'send.html'),
        setup: path.resolve(__dirname, 'setup.html'),
      },
    },
  },
  plugins: [
    {
      name: 'copy-static-root-assets',
      apply: 'build',
      closeBundle(error) {
        if (error) return;
        const distDir = path.resolve(__dirname, 'dist');
        for (const file of ['sw.js', '.nojekyll']) {
          const src = path.resolve(__dirname, file);
          const dst = path.resolve(distDir, file);
          if (fs.existsSync(distDir) && fs.existsSync(src)) {
            fs.copyFileSync(src, dst);
          }
        }
      },
    },
  ],
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
