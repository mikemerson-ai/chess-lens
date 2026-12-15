import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

const STOCKFISH_FILES = [
  { name: 'stockfish-19-lite-single.js', mime: 'text/javascript; charset=utf-8' },
  { name: 'stockfish-19-lite-single.wasm', mime: 'application/wasm' },
];

function serveStockfishPlugin(): Plugin {
  const binDir = path.resolve(__dirname, 'node_modules/stockfish/bin');
  return {
    name: 'serve-stockfish-wasm',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || '').split('?')[0];
        const match = STOCKFISH_FILES.find((f) => urlPath === `/engine/${f.name}`);
        if (!match) return next();
        const filePath = path.join(binDir, match.name);
        if (!fs.existsSync(filePath)) return next();
        res.setHeader('Content-Type', match.mime);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        fs.createReadStream(filePath).pipe(res);
      });
    },
    generateBundle() {
      for (const f of STOCKFISH_FILES) {
        const filePath = path.join(binDir, f.name);
        if (fs.existsSync(filePath)) {
          this.emitFile({
            type: 'asset',
            fileName: `engine/${f.name}`,
            source: fs.readFileSync(filePath),
          });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveStockfishPlugin()],
  build: {
    target: 'esnext',
  },
  optimizeDeps: {
    exclude: ['stockfish'],
  },
});
