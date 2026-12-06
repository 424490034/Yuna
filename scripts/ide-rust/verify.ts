import { spawnSync } from 'node:child_process';
import { resolveAddonPath } from './build';

/** 用子进程 dlopen 当前平台 addon，防止把坏产物带进安装。 */
export async function verifyAddon(addonPath: string): Promise<void> {
  // 子进程内加载 addon 并探测必需导出与版本号
  const probe = [
    'const m={exports:{}};',
    `process.dlopen(m, ${JSON.stringify(addonPath)});`,
    'const required=["diffLines","countTokens","grep","glob","vcsGitDiscover"];',
    'for (const name of required) if (typeof m.exports[name] !== "function") { console.error("missing "+name); process.exit(1); }',
    'const version = typeof m.exports.__yunaNativesBuildVersion === "function" ? m.exports.__yunaNativesBuildVersion() : null;',
    'if (!version) { console.error("missing version"); process.exit(1); }',
  ].join('');
  const result = spawnSync(process.execPath, ['-e', probe], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`addon load probe failed: ${addonPath}`);
  }
}

// 仅在作为入口脚本直接运行时校验，供测试导入时保持无副作用
const isDirectRun = (process.argv[1] ?? '').replace(/\\/g, '/').endsWith('/scripts/ide-rust/verify.ts');
if (isDirectRun) {
  const addonPath = resolveAddonPath(process.platform, process.arch, process.cwd());
  verifyAddon(addonPath).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
