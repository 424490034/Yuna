/**
 * 性能冒烟默认套件拆分配置测试
 *
 * 校验：默认 Jest 收集排除性能冒烟用例，独立性能入口解除排除且保留其它忽略规则。
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** 性能冒烟脚本名 */
const PERF_SMOKE_SCRIPT = 'test:perf:smoke';

/** 仓库根目录 */
const root = path.resolve(__dirname, '..', '..');

/** 根 package.json 结构 */
interface RootPackageJson {
  /** Jest 默认配置 */
  jest: {
    /** 默认忽略的测试路径正则 */
    testPathIgnorePatterns: string[];
    /** 测试环境标识 */
    testEnvironment: string;
  };
  /** npm 脚本清单 */
  scripts: Record<string, string>;
}

/** 性能用例路径选择辅助模块结构 */
interface PerfSmokeSelectionModule {
  /** 从性能入口脚本提取用例相对路径 */
  extractPerfSmokePaths: (script: string) => string[];
  /** 判断单个忽略正则是否命中任一绝对路径 */
  patternMatchesAnyPath: (pattern: string, absolutePaths: string[]) => boolean;
  /** 构建仅匹配性能用例的 testRegex */
  buildPerfSmokeTestRegex: (relativePaths: string[]) => string;
}

/** 性能独立配置结构 */
interface PerfJestConfig {
  /** 独立配置忽略的测试路径正则 */
  testPathIgnorePatterns: string[];
  /** 独立配置的用例匹配正则 */
  testRegex: string[];
  /** 独立配置测试环境标识 */
  testEnvironment: string;
}

/** 读取根 package.json */
function readRootPackageJson(): RootPackageJson {
  return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as RootPackageJson;
}

/** 判断指定忽略规则是否命中给定路径 */
function isIgnored(
  patterns: string[],
  absolutePath: string,
  selection: PerfSmokeSelectionModule,
): boolean {
  return patterns.some((pattern) => selection.patternMatchesAnyPath(pattern, [absolutePath]));
}

describe('性能冒烟默认套件拆分', () => {
  /** 根 package.json */
  const packageJson = readRootPackageJson();
  /** 从仓库根解析模块 */
  const requireFromRoot = createRequire(path.join(root, 'package.json'));
  /** 路径选择辅助模块 */
  const selection = requireFromRoot(
    './scripts/jest/perfSmokeSelection.cjs',
  ) as PerfSmokeSelectionModule;
  /** 性能入口脚本 */
  const perfScript = packageJson.scripts[PERF_SMOKE_SCRIPT] ?? '';
  /** 性能入口声明的相对路径 */
  const perfRelativePaths = selection.extractPerfSmokePaths(perfScript);
  /** 性能入口声明的绝对路径 */
  const perfAbsolutePaths = perfRelativePaths.map((relativePath) => path.join(root, relativePath));

  it('性能入口脚本声明真实存在的用例并加载独立配置', () => {
    expect(perfAbsolutePaths.length).toBeGreaterThan(0);
    for (const absolutePath of perfAbsolutePaths) {
      expect(existsSync(absolutePath)).toBe(true);
    }
    expect(perfScript).toContain('--config jest.perf.config.cjs');
  });

  it('默认 Jest 收集忽略全部性能冒烟用例', () => {
    const patterns = packageJson.jest.testPathIgnorePatterns;
    for (const absolutePath of perfAbsolutePaths) {
      expect(isIgnored(patterns, absolutePath, selection)).toBe(true);
    }
  });

  it('性能独立配置解除性能用例排除并保留其它忽略规则', () => {
    const perfConfig = requireFromRoot('./jest.perf.config.cjs') as PerfJestConfig;
    for (const absolutePath of perfAbsolutePaths) {
      expect(isIgnored(perfConfig.testPathIgnorePatterns, absolutePath, selection)).toBe(false);
    }
    const expectedRetained = packageJson.jest.testPathIgnorePatterns.filter(
      (pattern) => !selection.patternMatchesAnyPath(pattern, perfAbsolutePaths),
    );
    expect(perfConfig.testPathIgnorePatterns).toEqual(expectedRetained);
    expect(perfConfig.testPathIgnorePatterns).toContain('dist');
    expect(perfConfig.testPathIgnorePatterns.some((pattern) => pattern.includes('helpers'))).toBe(
      true,
    );
    expect(perfConfig.testEnvironment).toBe(packageJson.jest.testEnvironment);
  });

  it('性能独立配置的用例匹配规则只命中性能用例', () => {
    const perfConfig = requireFromRoot('./jest.perf.config.cjs') as PerfJestConfig;
    const perfRegex = new RegExp(perfConfig.testRegex.join('|'));
    for (const absolutePath of perfAbsolutePaths) {
      expect(perfRegex.test(absolutePath)).toBe(true);
    }
    const normalPath = path.join(
      root,
      'src/main/utils/aiRuntime/ide/exec/__tests__/shellBuiltinCore.test.ts',
    );
    expect(perfRegex.test(normalPath)).toBe(false);
  });

  it('普通非性能用例不会被默认收集排除', () => {
    const normalPath = path.join(
      root,
      'src/main/utils/aiRuntime/ide/exec/__tests__/shellBuiltinCore.test.ts',
    );
    expect(isIgnored(packageJson.jest.testPathIgnorePatterns, normalPath, selection)).toBe(false);
  });
});
