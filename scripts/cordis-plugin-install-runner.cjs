/**
 * 插件安装链路端到端验收运行器：第三方插件目录 → 产品安装链路 → 运行态。
 *
 * 用法：PLUGIN_DIR=<绝对路径> node_modules/electron/dist/electron.exe scripts/cordis-plugin-install-runner.cjs
 * 结果写 node_modules/.cache/cordis-plugin-install-verify/result.json
 */
const { app } = require('electron');
const path = require('node:path');
const esbuild = require('esbuild');

/** 打包产物路径（缓存目录，不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-plugin-install-verify');
/** 打包产物文件 */
const BUNDLE_PATH = path.join(CACHE_DIR, 'installBundle.cjs');

esbuild.buildSync({
  entryPoints: [path.resolve(__dirname, 'cordis-plugin-install-verify.ts')],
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
    // info 安装链路宿主侧传递依赖：bundle 时无法内联（原生模块/可选驱动），运行时由 node_modules 解析
    'knex',
    'sqlite3',
    'pg',
    'mysql',
    'mysql2',
    'mariadb*',
    'oracledb',
    'tedious',
    'cpu-features',
    'fsevents',
    'onnxruntime-node',
    '@napi-rs/*',
    '@modelcontextprotocol/*',
    'music-metadata',
    'quickjs-wasi',
  ],
  logLevel: 'silent',
});

const { runPluginInstallVerify } = require(BUNDLE_PATH);

/** 待验收插件目录（必须由调用方给出绝对路径） */
const PLUGIN_DIR = process.env.PLUGIN_DIR;

app.whenReady().then(async () => {
  let output;
  try {
    if (!PLUGIN_DIR) {
      throw new Error('PLUGIN_DIR 未设置');
    }
    output = await runPluginInstallVerify(path.resolve(PLUGIN_DIR), CACHE_DIR);
  } catch (error) {
    output = { fatal: error instanceof Error ? error.stack : String(error) };
  }
  require('node:fs').mkdirSync(CACHE_DIR, { recursive: true });
  require('node:fs').writeFileSync(
    path.join(CACHE_DIR, 'result.json'),
    JSON.stringify(output, null, 2),
    'utf8',
  );
  console.log('PLUGIN_INSTALL_VERIFY_DONE');
  app.quit();
});
