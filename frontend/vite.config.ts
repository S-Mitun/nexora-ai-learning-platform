/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

/** Python for the code lab (17R): Pyodide's own files from node_modules, at /pyodide/. They are copied as they are and
 *  only downloaded when a student first runs Python. Never from a CDN. */
function pyodideFiles(): Plugin {
  const dir = path.resolve(__dirname, 'node_modules/pyodide');
  const types: Record<string, string> = {
    'pyodide.mjs': 'text/javascript', 'pyodide.asm.mjs': 'text/javascript', 'pyodide.asm.wasm': 'application/wasm',
    'python_stdlib.zip': 'application/zip', 'pyodide-lock.json': 'application/json',
  };
  return {
    name: 'nexora-pyodide-files',
    configureServer(server) {
      server.middlewares.use('/pyodide', (req, res, next) => {
        const file = (req.url ?? '').split('?')[0].slice(1);
        if (!Object.prototype.hasOwnProperty.call(types, file)) { next(); return; }
        res.setHeader('Content-Type', types[file]);
        fs.createReadStream(path.join(dir, file)).pipe(res);
      });
    },
    generateBundle() {
      for (const file of Object.keys(types)) this.emitFile({ type: 'asset', fileName: `pyodide/${file}`, source: fs.readFileSync(path.join(dir, file)) });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), pyodideFiles()],
  worker: { format: 'es' }, // the code labs run in module workers
  optimizeDeps: { include: ['sql.js'] },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Long-lived vendor chunks: app deploys do not invalidate cached libraries.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
          data: ['@tanstack/react-query', 'i18next', 'react-i18next'],
          ui: ['@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-tooltip',
            '@radix-ui/react-tabs', '@radix-ui/react-switch', 'cmdk', 'lucide-react'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: true,
  },
});

