#!/usr/bin/env node

/**
 * 构建浏览器扩展使用的安全桥 IIFE 包。
 * 扩展是纯 JS，无法直接引用 TypeScript/npm 模块。
 */

import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 仓库根目录
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

await build({
  entryPoints: [join(ROOT, 'src/shared/secureBridge/browser.ts')],
  outfile: join(ROOT, 'resources/download-extension/vendor/secure-bridge.js'),
  bundle: true,
  format: 'iife',
  globalName: 'YunaSecureBridge',
  platform: 'browser',
  target: ['chrome120', 'firefox121'],
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
  footer: {
    js: 'globalThis.YunaSecureBridge = YunaSecureBridge;',
  },
});
