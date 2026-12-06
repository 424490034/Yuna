/**
 * 服务面挂载可行性探测：Electron 主进程运行器。
 *
 * 用法：node_modules/electron/dist/electron.exe scripts/cordis-mount-probe-runner.cjs
 * 说明：探测必须在真实 Node/Electron 环境执行（jest 沙箱无法加载纯 ESM 官方包）。
 */
const { app } = require('electron');
const path = require('node:path');
const esbuild = require('esbuild');

/** 打包产物路径（缓存目录，不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-mount-probe');
const BUNDLE_PATH = path.join(CACHE_DIR, 'probeBundle.cjs');

esbuild.buildSync({
  entryPoints: [path.resolve(__dirname, 'cordis-mount-probe.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: BUNDLE_PATH,
  external: ['electron', '@deepseek-ai/cordis', '@deepseek-ai/dsh-*', '@deepseek-ai/schemastery', '@deepseek-ai/cosmokit'],
  logLevel: 'silent',
});

const { runMountProbe } = require(BUNDLE_PATH);

app.whenReady().then(async () => {
  let results;
  try {
    results = await runMountProbe(path.resolve(__dirname, '..'));
  } catch (error) {
    results = [{ pkg: '(probe)', verdict: 'import-fail', reason: String(error) }];
  }
  console.log('MOUNT_PROBE:', JSON.stringify(results, null, 2));
  app.quit();
});
