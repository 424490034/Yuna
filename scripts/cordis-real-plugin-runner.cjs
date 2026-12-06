/**
 * 真实插件端到端验收：Electron 主进程运行器。
 *
 * 用法：node_modules/electron/dist/electron.exe scripts/cordis-real-plugin-runner.cjs
 * 说明：jest 沙箱无法加载真实 ESM 插件包，因此该链路必须在 Electron 真实环境执行。
 *       产物打包到 node_modules/.cache 下，不进入仓库。
 */
const { app } = require('electron');
const path = require('node:path');
const esbuild = require('esbuild');

/** 打包产物路径（缓存目录，不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-real-plugin-verify');
/** 打包产物文件 */
const BUNDLE_PATH = path.join(CACHE_DIR, 'verifyBundle.cjs');

// info 打包验收入口：cordis 系列保持 external，确保验证的是真实 npm 解析而非内联副本
esbuild.buildSync({
  entryPoints: [path.resolve(__dirname, 'cordis-real-plugin-verify.ts')],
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
    // info 内联会丢失模块身份（createRequire 收到 undefined）
    '@deepseek-ai/dsh-*',
  ],
  logLevel: 'silent',
});

const { runRealPluginVerify } = require(BUNDLE_PATH);

// info 验收插件包名：缺省验证 dsh-tool-todo，可用 VERIFY_PKG 覆盖（如 dsh-tool-fs / dsh-tool-bash）
const VERIFY_PKG = process.env.VERIFY_PKG || 'dsh-tool-todo';

app.whenReady().then(async () => {
  let output;
  try {
    const pkgDir = path.dirname(require.resolve(`@deepseek-ai/${VERIFY_PKG}/package.json`));
    output = await runRealPluginVerify(pkgDir, app.getPath('userData'));
  } catch (error) {
    output = { fatal: error instanceof Error ? error.stack : String(error) };
  }
  console.log('VERIFY_RESULT:', JSON.stringify(output, null, 2));
  app.quit();
});
