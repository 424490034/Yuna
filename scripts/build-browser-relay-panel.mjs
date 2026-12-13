// info 构建侧栏 React 面板：esbuild 打包 panel-src 到扩展目录产物
// info 产物为 IIFE 自包含 bundle（含 react/react-dom），由 panel-react.html 加载
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const entry = path.join(appRoot, 'resources', 'browser-relay', 'panel-src', 'main.tsx');
const outfile = path.join(appRoot, 'resources', 'browser-relay', 'extension', 'panel-react.js');

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome110'],
  jsx: 'automatic',
  minify: false,
  sourcemap: false,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
});

console.log(`[build-panel] 产物: ${outfile}`);
