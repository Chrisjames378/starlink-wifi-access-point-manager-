import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    worker: {
      format: 'es' as const,
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const srcDir = path.resolve(__dirname, 'src/assets');
          const outDir = path.resolve(__dirname, 'dist/src/assets');
          if (fs.existsSync(srcDir)) {
            fs.mkdirSync(outDir, { recursive: true });
            fs.cpSync(srcDir, outDir, { recursive: true });
          }
        },
      },
    ],
  };
});
