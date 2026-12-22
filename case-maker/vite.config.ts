import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// GitHub Pages（https://<user>.github.io/<repo>/）でも動くよう相対パスで出力
export default defineConfig({ base: './', define: { __APP_VERSION__: JSON.stringify(pkg.version) }, build: { outDir: 'dist', chunkSizeWarningLimit: 1500 } });
