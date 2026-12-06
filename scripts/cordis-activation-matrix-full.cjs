/**
 * 全量激活矩阵验收运行器：直接指定完整插件范围（tool 家族 + connector 家族）。
 *
 * 与 cordis-activation-matrix-runner.cjs 的差异：不经环境变量/命令行传参，
 * 直接调用 runActivationMatrix 并显式传入 FULL_PLUGIN_MATRIX。
 */
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');

/** 打包产物路径（缓存目录，不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-activation-matrix');
/** 打包产物文件 */
const BUNDLE_PATH = path.join(CACHE_DIR, 'matrixBundle.cjs');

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
    '@deepseek-ai/dsh-*',
  ],
  logLevel: 'silent',
});

const { runActivationMatrix, FULL_PLUGIN_MATRIX } = require(BUNDLE_PATH);

app.whenReady().then(async () => {
  let output;
  try {
    /** 全量范围：tool 家族 + connector 家族 */
    const scope = [...FULL_PLUGIN_MATRIX];
    output = await runActivationMatrix(
      path.resolve(__dirname, '..'),
      CACHE_DIR,
      scope,
    );
  } catch (error) {
    output = { fatal: error instanceof Error ? error.stack : String(error) };
  }
  fs.writeFileSync(path.join(CACHE_DIR, 'result-full.json'), JSON.stringify(output, null, 2), 'utf8');
  console.log('FULL_MATRIX_DONE scope=' + (output.rows ? output.rows.length : -1));
  app.quit();
});
