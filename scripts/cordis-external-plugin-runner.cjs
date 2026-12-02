/**
 * 外部插件目录端到端验收运行器：验证社区/第三方插件可被本仓完整接入。
 *
 * 用法：PLUGIN_DIR=<绝对路径> node_modules/electron/dist/electron.exe scripts/cordis-external-plugin-runner.cjs
 * 说明：与 cordis-real-plugin-runner.cjs 同链路，但插件目录由外部给定（含 GitHub 来源的 no-npm 插件）。
 */
const { app } = require('electron');
const path = require('node:path');
const esbuild = require('esbuild');

/** 打包产物路径（缓存目录，不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-external-plugin-verify');
/** 打包产物文件 */
const BUNDLE_PATH = path.join(CACHE_DIR, 'verifyBundle.cjs');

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
    '@deepseek-ai/dsh-*',
  ],
  logLevel: 'silent',
});

const { runRealPluginVerify } = require(BUNDLE_PATH);

/** 待验收插件目录（必须由调用方给出绝对路径） */
const PLUGIN_DIR = process.env.PLUGIN_DIR;

app.whenReady().then(async () => {
  let output;
  try {
    if (!PLUGIN_DIR) {
      throw new Error('PLUGIN_DIR 未设置');
    }
    output = await runRealPluginVerify(path.resolve(PLUGIN_DIR), CACHE_DIR);
  } catch (error) {
    output = { fatal: error instanceof Error ? error.stack : String(error) };
  }
  require('node:fs').writeFileSync(
    path.join(CACHE_DIR, 'result.json'),
    JSON.stringify(output, null, 2),
    'utf8',
  );
  console.log('EXTERNAL_VERIFY_DONE');
  app.quit();
});
