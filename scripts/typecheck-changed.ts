// 定向类型检查 CLI：按 git 变更推导受影响编译单元，串行执行 tsgo
// 供 pre-commit 与手动快速自查使用；全量兜底由 typecheck / typecheck --serial 承担
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { decideUnits, PROJECT_BY_UNIT, type CompileUnit } from './lib/typecheck-changed-core';

// 仓库根目录（本脚本位于 scripts/ 下）
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// tsgo 原生编译器 bin 脚本路径
const tsgo = path.join(root, 'node_modules', '@typescript', 'native-preview', 'bin', 'tsgo');

// 仅关心 TypeScript 源文件的变更
const TS_EXT_RE = /\.(c|m)?tsx?$/;

/**
 * 收集 git 变更文件：已跟踪修改（相对 HEAD）+ 未跟踪新文件，归一为正斜杠
 * @returns 仓库相对路径列表（含已删除文件，删除同样影响类型）
 */
function collectChangedFiles(): string[] {
  const tracked = execFileSync('git', ['diff', '--name-only', 'HEAD'], { cwd: root })
    .toString()
    .split('\n');
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root })
    .toString()
    .split('\n');
  return [...tracked, ...untracked]
    .map((item) => item.trim().replace(/\\/g, '/'))
    .filter((item) => item && TS_EXT_RE.test(item));
}

/**
 * 构造跨单元引用检测：在目标单元目录内 grep 变更文件的 import specifier
 * 匹配形如 '../../main/utils/foo' 的相对导入（可带扩展名），不做传递闭包
 * @param file 变更文件的仓库相对路径
 * @param targetUnit 待检测的目标编译单元
 * @returns true=有引用 false=无引用 null=检测失败（git 异常）
 */
function checkReference(file: string, targetUnit: CompileUnit): boolean | null {
  // specifier 片段：去掉 src/ 前缀与扩展名，得到 main/... 或 renderer/... 形式
  const spec = file.replace(/^src\//, '').replace(/\.(c|m)?tsx?$/, '');
  // 正则转义后匹配 quote 结尾的 import specifier（允许带扩展名）
  const escaped = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = `${escaped}(\\.[A-Za-z0-9]+)?['"]`;
  // 目标搜索目录：检测对侧单元是否引用本侧文件
  const searchDir = targetUnit === 'main' ? 'src/main' : 'src/renderer';
  try {
    const result = execFileSync('git', ['grep', '-lE', pattern, '--', searchDir], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return result.toString().trim().length > 0;
  } catch (error) {
    // git grep 退出码 1 表示无匹配，属正常结果；其余异常按检测失败处理
    const exitCode = (error as { status?: number }).status;
    if (exitCode === 1) return false;
    return null;
  }
}

/**
 * 串行执行单个编译单元的类型检查（控制峰值内存，单 tsgo ≈1.7GB）
 * @param unit 编译单元
 * @returns 退出码（0 通过）
 */
function runUnit(unit: CompileUnit): Promise<number> {
  const project = PROJECT_BY_UNIT[unit];
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const child = spawn(process.execPath, [tsgo, '--noEmit', '-p', project], {
      cwd: root,
      stdio: 'inherit',
    });
    child.on('close', (code) => {
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      process.stdout.write(`[typecheck:changed] ${unit} 单元完成，退出码 ${code ?? -1}，耗时 ${seconds}s\n`);
      resolve(code ?? 1);
    });
  });
}

// 主流程：收集变更 → 判定单元 → 串行执行
async function main(): Promise<void> {
  // --dry-run：只打印判定结果不执行 tsgo，供排障与快速验证
  const dryRun = process.argv.includes('--dry-run');
  const changedFiles = collectChangedFiles();
  const decision = decideUnits({ changedFiles, checkReference });

  process.stdout.write(`[typecheck:changed] 变更 TypeScript 文件 ${changedFiles.length} 个\n`);
  for (const reason of decision.reasons) {
    process.stdout.write(`[typecheck:changed] · ${reason}\n`);
  }

  // 无受影响单元：直接通过
  if (decision.units.length === 0) {
    process.stdout.write('[typecheck:changed] 无需类型检查，通过\n');
    process.exit(0);
  }

  process.stdout.write(`[typecheck:changed] 受影响单元：${decision.units.join(' + ')}（串行执行控制内存）\n`);

  // 试运行模式：到此为止，退出码恒为 0
  if (dryRun) {
    process.stdout.write('[typecheck:changed] dry-run 结束，未执行 tsgo\n');
    process.exit(0);
  }

  // 串行执行：逐单元跑完释放再起下一个，峰值锁定单 tsgo 内存
  const results: number[] = [];
  for (const unit of decision.units) {
    results.push(await runUnit(unit));
  }

  process.exit(results.every((code) => code === 0) ? 0 : 1);
}

// 入口：异常统一上报，避免静默失败
main().catch((error: unknown) => {
  process.stderr.write(`[typecheck:changed] 执行失败：${String(error)}\n`);
  process.exit(1);
});
