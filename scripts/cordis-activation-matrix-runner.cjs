/**
 * 插件激活矩阵验收：Electron 主进程运行器。
 *
 * 用法：ELECTRON_RUN_AS_NODE 无需；直接 node_modules/electron/dist/electron.exe scripts/cordis-activation-matrix-runner.cjs
 * 说明：官方插件包为纯 ESM，必须在 Electron 主进程加载；jest 沙箱无法覆盖。
 */
const { app } = require('electron');
const path = require('node:path');
const esbuild = require('esbuild');

/** 打包产物路径（缓存目录，不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-activation-matrix');
/** 打包产物文件 */
const BUNDLE_PATH = path.join(CACHE_DIR, 'matrixBundle.cjs');

// info 打包验收入口：cordis 与官方包保持 external，确保验证真实 npm 解析结果
esbuild.buildSync({
  entryPoints: [path.resolve(__dirname, 'cordis-activation-matrix.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: BUNDLE_PATH,
  external: [
    'electron',
    'electron-log',
    'electron-store',
    '@deepseek-ai/cordis',
    '@deepseek-ai/cordis-plugin-loader',
    '@deepseek-ai/cordis-plugin-include',
    '@deepseek-ai/schemastery',
    '@deepseek-ai/cosmokit',
    // info 官方能力服务及其依赖链保持 external：包内使用 import.meta.url 解析，
    // info 内联会丢失模块身份
    '@deepseek-ai/dsh-*',
  ],
  logLevel: 'silent',
});

const { runActivationMatrix } = require(BUNDLE_PATH);

app.whenReady().then(async () => {
  let output;
  try {
    output = await runActivationMatrix(path.resolve(__dirname, '..'), app.getPath('userData'));
  } catch (error) {
    output = { fatal: error instanceof Error ? error.stack : String(error) };
  }
  console.log('MATRIX_RESULT:', JSON.stringify(output, null, 2));
  app.quit();
});
