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

/** 找出仅被测试引用的内核文件 */
export function findUnwired(rootDir: string, targets: readonly string[] = CORE_TARGETS): string[] {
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
      unresolved.push(path.relative(rootDir, target));
    }
  }
  return unresolved;
}

/** CLI 入口 */
function main(): void {
  const root = process.argv.includes('--root')
    ? process.argv[process.argv.indexOf('--root') + 1]
    : process.cwd();
  const unwired = findUnwired(root);
  if (unwired.length === 0) {
    console.log('[check-core-wiring] PASS：所有内核均有生产引用');
    return;
  }
  console.error(`[check-core-wiring] FAIL：${unwired.length} 个内核仅被测试引用`);
  for (const file of unwired) {
    console.error(`  - ${file}`);
  }
  process.exitCode = 1;
}

if (require.main === module) {
  main();
}
