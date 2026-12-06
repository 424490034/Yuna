/**
 * connector 家族激活验收运行器（单独范围，避免与 tool 家族混跑干扰）。
 */
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');

const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-activation-matrix');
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

const { runActivationMatrix } = require(BUNDLE_PATH);

app.whenReady().then(async () => {
  let output;
  try {
    // info 逐包验证 connector 家族：feishu 激活期需联网下载 CLI，此处先校验不依赖网络的服务连接件
    const scope = (process.env.CONNECTOR_SCOPE ?? '@deepseek-ai/dsh-notion').split(',').map((s) => s.trim()).filter(Boolean);
    output = await runActivationMatrix(
      path.resolve(__dirname, '..'),
      CACHE_DIR,
      scope,
    );
  } catch (error) {
    output = { fatal: error instanceof Error ? error.stack : String(error) };
  }
  fs.writeFileSync(path.join(CACHE_DIR, 'result-connector.json'), JSON.stringify(output, null, 2), 'utf8');
  console.log('CONNECTOR_MATRIX_DONE rows=' + (output.rows ? output.rows.length : -1));
  app.quit();
});
