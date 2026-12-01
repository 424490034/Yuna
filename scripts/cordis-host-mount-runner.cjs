/**
 * 宿主服务挂载整链验证（Electron 主进程执行）。
 *
 * 调用生产代码 mountDshHostServices（与运行时同一路径），确认 connector 两个服务
 * 出现在「实际提供集合」中，证明真实挂载链（不只是一次性探测）已生效。
 * 结果写入 node_modules/.cache（不入库）。
 */
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { app } = require('electron');

/** 缓存目录（不入库） */
const CACHE_DIR = path.resolve(__dirname, '../node_modules/.cache/cordis-host-mount');
const BUNDLE_PATH = path.join(CACHE_DIR, 'mountBundle.cjs');
const ENTRY_PATH = path.join(CACHE_DIR, 'mountEntry.ts');

/** 生产模块绝对路径（转正斜杠，避免 Windows 反斜杠在模板串中被吞） */
const MOUNT_MODULE = path
  .resolve(__dirname, '../src/main/utils/aiRuntime/ide/plugins/cordis/services/cordisHostServiceMount')
  .split(path.sep)
  .join('/');
const CATALOG_MODULE = path
  .resolve(__dirname, '../src/main/utils/aiRuntime/ide/plugins/cordis/cordisServiceCatalog')
  .split(path.sep)
  .join('/');

/** 入口源码（用数组 join，避免模板串里的反斜杠与引号问题） */
const ENTRY_LINES = [
  "import { Context } from '@deepseek-ai/cordis';",
  "import Loader from '@deepseek-ai/cordis-plugin-loader';",
  `import { mountDshHostServices, resetDshHostServices } from '${MOUNT_MODULE}';`,
  `import { readProvidedServiceKeys } from '${CATALOG_MODULE}';`,
  '',
  'export async function runHostMountProbe() {',
  '  const ctx = new Context();',
  '  try {',
  '    await ctx.plugin(Loader, { baseUrl: process.cwd() });',
  '    await mountDshHostServices(ctx);',
  '    const provided = readProvidedServiceKeys();',
  '    return {',
  '      ok: true,',
  '      hasCliAccounts: provided.includes("cliAccounts"),',
  '      hasUpstreamSkills: provided.includes("upstreamSkills"),',
  '      connectors: provided.filter((k) => k === "cliAccounts" || k === "upstreamSkills"),',
  '      total: provided.length,',
  '    };',
  '  } catch (error) {',
  '    return { ok: false, error: String((error && error.message) || error), stack: String((error && error.stack) || "") };',
  '  } finally {',
  '    resetDshHostServices();',
  '    await ctx.fiber.dispose().catch(() => undefined);',
  '  }',
  '}',
];

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.writeFileSync(ENTRY_PATH, ENTRY_LINES.join('\n'), 'utf8');

try {
  esbuild.buildSync({
    entryPoints: [ENTRY_PATH],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile: BUNDLE_PATH,
    external: [
      'electron',
      '@deepseek-ai/cordis',
      '@deepseek-ai/cordis-plugin-*',
      '@deepseek-ai/dsh-*',
      '@deepseek-ai/schemastery',
      '@deepseek-ai/cosmokit',
      'electron-store',
    ],
    logLevel: 'silent',
  });
} catch (error) {
  fs.writeFileSync(
    path.join(CACHE_DIR, 'result.json'),
    JSON.stringify({ ok: false, stage: 'build', error: String((error && error.message) || error) }, null, 2),
    'utf8',
  );
  console.log('HOST_MOUNT_BUILD_FAILED');
  app.whenReady().then(() => app.quit());
  return;
}

app.whenReady().then(async () => {
  let result;
  try {
    const { runHostMountProbe } = require(BUNDLE_PATH);
    result = await runHostMountProbe();
  } catch (error) {
    result = { ok: false, stage: 'run', error: String((error && error.message) || error) };
  }
  fs.writeFileSync(path.join(CACHE_DIR, 'result.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log('HOST_MOUNT_PROBE_DONE');
  app.quit();
});
