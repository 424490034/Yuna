// info 构建浏览器中继前端资源：把 React 侧栏与离屏 GIF 编码源打包到扩展目录
// info 统一输出为 IIFE，侧栏依赖仍由 react/react-dom 自带，离屏依赖（含 gifenc）在此构建期打包
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const extensionRoot = path.join(appRoot, 'resources', 'browser-relay', 'extension');
const sharedChatUiRoot = path.join(appRoot, 'src', 'shared', 'chat-ui');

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

// info 合并共享聊天 UI 的令牌与样式为扩展内独立 CSS，扩展加载即可用
const tokensCss = await fs.readFile(path.join(sharedChatUiRoot, 'tokens.css'), 'utf8');
const chatCss = await fs.readFile(path.join(sharedChatUiRoot, 'chat.css'), 'utf8');
const chatUiCss = `/* info 由构建脚本合并生成的共享聊天 UI 样式，请勿手动编辑 */\n${tokensCss}\n${chatCss}`;
await fs.writeFile(path.join(extensionRoot, 'panel-chat-ui.css'), chatUiCss, 'utf8');

console.log(`[build-panel] 完成: ${path.join(extensionRoot, 'panel-chat-ui.css')}`);

// info 离屏文档入口打包为 offscreen.js，gifenc 仅在此构建期进入产物
await build({
  ...shared,
  entryPoints: [path.join(extensionRoot, 'offscreen', 'main.js')],
  outfile: path.join(extensionRoot, 'offscreen.js'),
});

console.log(`[build-panel] 完成: ${path.join(extensionRoot, 'offscreen.js')}`);
