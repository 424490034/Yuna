import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

/** 默认扫描的内核目录 */
export const CORE_TARGETS: readonly string[] = [
  'src/main/utils/aiRuntime/ide/chat/contextEntries',
  'src/main/utils/aiRuntime/ide/chat/nativeCompaction',
  'src/main/utils/aiRuntime/core/dialect',
  'src/main/utils/aiRuntime/ide/subagents',
  'src/main/utils/aiRuntime/ide/chat/planStateCore.ts',
  'src/main/utils/aiRuntime/ide/chat/planApprovalCore.ts',
  'src/main/utils/aiRuntime/ide/chat/planAutosaveCore.ts',
  'src/main/utils/aiRuntime/ide/chat/planProtectionCore.ts',
  'src/main/utils/aiRuntime/ide/chat/planHandoffCore.ts',
];

/** 明确的未接线白名单（相对路径统一为 posix 分隔符；理由不得为空） */
export const CORE_WIRING_WHITELIST: Readonly<Record<string, string>> = {
  'src/main/utils/aiRuntime/ide/subagents/worker/subagentStorageBoundary.ts':
    '纯语义锚点：事件独立路由与 mirror 单连接判据仅由单测锚定；运行期语义由 workerRpcCore 独立链路承载，接入生产调用会重复路由',
  'src/main/utils/aiRuntime/ide/subagents/worker/subagentWorkerEntry.ts':
    'worker 线程入口：仅由主线程按产物路径 new Worker 拉起，静态 import 会在主进程执行并触发 parentPort 守卫',
};

/** 统一为 posix 相对路径，避免平台分隔符差异影响白名单匹配 */
function normalizeRelative(relativePath: string): string {
  return relativePath.replace(/\\/g, '/');
}

/** 是否为测试文件 */
function isTestFile(file: string): boolean {
  return file.includes(`${path.sep}__tests__${path.sep}`) || /\.test\.[cm]?[jt]sx?$/.test(file);
}

/** 递归收集 TypeScript 源文件 */
function collectSources(rootDir: string): string[] {
  const result: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (/\.tsx?$/.test(name) && !isTestFile(full)) {
        result.push(full);
      }
    }
  };
  walk(rootDir);
  return result;
}

/** 展开目标为文件列表 */
function collectTargets(rootDir: string, targets: readonly string[]): string[] {
  const files: string[] = [];
  for (const target of targets) {
    const full = path.join(rootDir, target);
    if (!existsSync(full)) {
      continue;
    }
    if (statSync(full).isDirectory()) {
      files.push(...collectSources(full));
    } else if (!isTestFile(full)) {
      files.push(full);
    }
  }
  return files;
}

/** 读取源码中的模块说明符 */
function moduleSpecifiers(content: string): string[] {
  const result: string[] = [];
  const patterns = [
    /from\s+['"]([^'"]+)['"]/g,
    /require\(\s*['"]([^'"]+)['"]\s*\)/g,
    /import\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      result.push(match[1]);
    }
  }
  return result;
}

/** 判断说明符是否指向模块名 */
function matchesModule(specifier: string, stem: string): boolean {
  const normalized = specifier.replace(/\\/g, '/');
  return normalized === stem || normalized.endsWith(`/${stem}`) || normalized.endsWith(`/${stem}.ts`);
}

/** 找出仅被测试引用的内核文件（未过滤白名单） */
function findUnresolved(rootDir: string, targets: readonly string[]): string[] {
  const sources = collectSources(path.join(rootDir, 'src'));
  const targetsFiles = collectTargets(rootDir, targets);
  const unresolved: string[] = [];
  for (const target of targetsFiles) {
    const stem = path.basename(target).replace(/\.tsx?$/, '');
    const self = path.resolve(target);
    const wired = sources.some((source) => {
      if (path.resolve(source) === self) {
        return false;
      }
      return moduleSpecifiers(readFileSync(source, 'utf8')).some((specifier) => matchesModule(specifier, stem));
    });
    if (!wired) {
      unresolved.push(normalizeRelative(path.relative(rootDir, target)));
    }
  }
  return unresolved;
}

/** 白名单问题（失效条目或缺失理由） */
export interface WiringWhitelistProblem {
  /** 白名单相对路径 */
  path: string;
  /** 问题说明 */
  message: string;
}

/** 接线检查报告 */
export interface WiringReport {
  /** 真实未接线（未命中白名单） */
  unwired: string[];
  /** 本次实际生效的白名单条目 */
  whitelisted: Array<{ path: string; reason: string }>;
  /** 白名单自身问题（不得静默忽略） */
  problems: WiringWhitelistProblem[];
}

/**
 * 生成接线检查报告：
 * - 白名单命中项单独列出并保留理由，避免静默忽略；
 * - 已接线或已删除的白名单条目视为失效问题，强制清理；
 * - 空理由视为问题，白名单必须可审计。
 */
export function inspectWiring(
  rootDir: string,
  targets: readonly string[] = CORE_TARGETS,
  whitelist: Readonly<Record<string, string>> = CORE_WIRING_WHITELIST,
): WiringReport {
  const unresolved = new Set(findUnresolved(rootDir, targets));
  const report: WiringReport = { unwired: [], whitelisted: [], problems: [] };
  // info 仅有效白名单（理由非空且仍处于未接线）才豁免检查，避免空理由条目被误放行
  const valid = new Set<string>();
  for (const [rawPath, rawReason] of Object.entries(whitelist)) {
    const entryPath = normalizeRelative(rawPath);
    const reason = rawReason.trim();
    if (!reason) {
      report.problems.push({ path: entryPath, message: '白名单缺少理由' });
      continue;
    }
    if (!unresolved.has(entryPath)) {
      report.problems.push({
        path: entryPath,
        message: '白名单条目已失效（文件已接线或不存在），需清理',
      });
      continue;
    }
    valid.add(entryPath);
    report.whitelisted.push({ path: entryPath, reason });
  }
  for (const entry of unresolved) {
    if (!valid.has(entry)) {
      report.unwired.push(entry);
    }
  }
  report.unwired.sort();
  report.whitelisted.sort((left, right) => left.path.localeCompare(right.path));
  report.problems.sort((left, right) => left.path.localeCompare(right.path));
  return report;
}

/** 找出仅被测试引用的内核文件（命中白名单的条目不计入） */
export function findUnwired(
  rootDir: string,
  targets: readonly string[] = CORE_TARGETS,
  whitelist: Readonly<Record<string, string>> = CORE_WIRING_WHITELIST,
): string[] {
  return inspectWiring(rootDir, targets, whitelist).unwired;
}

/** CLI 入口 */
function main(): void {
  const root = process.argv.includes('--root')
    ? process.argv[process.argv.indexOf('--root') + 1]
    : process.cwd();
  const report = inspectWiring(root);
  if (report.problems.length > 0) {
    console.error(`[check-core-wiring] FAIL：白名单存在 ${report.problems.length} 个问题`);
    for (const problem of report.problems) {
      console.error(`  - ${problem.path}: ${problem.message}`);
    }
    process.exitCode = 1;
  }
  if (report.unwired.length > 0) {
    console.error(`[check-core-wiring] FAIL：${report.unwired.length} 个内核仅被测试引用`);
    for (const file of report.unwired) {
      console.error(`  - ${file}`);
    }
    process.exitCode = 1;
  }
  if (process.exitCode === 1) {
    return;
  }
  console.log('[check-core-wiring] PASS：所有内核均有生产引用或命中明确白名单');
  for (const entry of report.whitelisted) {
    console.log(`  - 白名单 ${entry.path}: ${entry.reason}`);
  }
}

if (require.main === module) {
  main();
}
