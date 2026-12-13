// info 构建浏览器中继前端资源：把 React 侧栏与离屏 GIF 编码源打包到扩展目录
// info 统一输出为 IIFE，侧栏依赖仍由 react/react-dom 自带，离屏依赖（含 gifenc）在此构建期打包
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const extensionRoot = path.join(appRoot, 'resources', 'browser-relay', 'extension');

/** 通用打包配置 */
const shared = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome110'],
  minify: false,
  sourcemap: false,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
};

// info 侧栏 React 入口打包为 panel-react.js，供 panel-react.html 直接加载
await build({
  ...shared,
  entryPoints: [path.join(appRoot, 'resources', 'browser-relay', 'panel-src', 'main.tsx')],
  outfile: path.join(extensionRoot, 'panel-react.js'),
  jsx: 'automatic',
});

console.log(`[build-panel] 完成: ${path.join(extensionRoot, 'panel-react.js')}`);

// info 离屏文档入口打包为 offscreen.js，gifenc 仅在此构建期进入产物
await build({
  ...shared,
  entryPoints: [path.join(extensionRoot, 'offscreen', 'main.js')],
  outfile: path.join(extensionRoot, 'offscreen.js'),
});

console.log(`[build-panel] 完成: ${path.join(extensionRoot, 'offscreen.js')}`);
