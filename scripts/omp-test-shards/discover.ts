/** 测试文件发现与用例数量估算。 */
import fs from 'node:fs';
import path from 'node:path';
import type { DiscoveredTestFile } from './types';

/** 不进入的目录。 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.cache',
  '.vite',
  'dist',
  'dist-electron',
  'release',
  'build',
  'coverage',
  'vendor',
]);

/** 不进入的连续路径片段。 */
const SKIP_SEGMENTS = [
  'ci/superpowers',
  'tools/download-cli/tests',
];

/** 允许的测试文件扩展名。 */
const TEST_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);

/** 测试声明匹配。 */
const TEST_CASE_PATTERN = /^\s*(?:it|test)(?:\.(?:each|only|skip|concurrent|todo|failing))?\s*\(/gm;

/** 统一转换为正斜杠。 */
export function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}

/** 判断是否测试文件，遵循 Jest 默认命名约定。 */
export function isTestFile(relativePath: string): boolean {
  const normalized = relativePath.split('\\').join('/');
  if (!TEST_EXTENSIONS.has(path.posix.extname(normalized))) {
    return false;
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => SKIP_DIRS.has(segment))) {
    return false;
  }
  if (SKIP_SEGMENTS.some((segment) => normalized.includes(`${segment}/`))) {
    return false;
  }
  if (/nodeServer\/server\/.+\/test\.ts$/.test(normalized)) {
    return false;
  }
  if (segments.includes('__mocks__')) {
    return false;
  }
  const fileName = segments[segments.length - 1] ?? '';
  if (fileName.endsWith('.d.ts') || fileName === 'setupTests.ts') {
    return false;
  }
  const inTestsDir = segments.includes('__tests__');
  if (inTestsDir && segments.includes('helpers')) {
    return false;
  }
  if (inTestsDir) {
    return true;
  }
  return /\.(?:test|spec)\.[jt]sx?$/.test(fileName);
}

/** 推导目录分组键：去掉 __tests__ 后取前三级。 */
export function deriveDirectoryKey(relativePath: string): string {
  const normalized = relativePath.split('\\').join('/');
  const segments = normalized.split('/').slice(0, -1);
  const withoutTests = segments.filter((segment) => segment !== '__tests__');
  if (withoutTests.length === 0) {
    return '.';
  }
  return withoutTests.slice(0, 3).join('/');
}

/** 粗略统计文件内 it/test 声明数量，至少为 1。 */
export function countTestCases(source: string): number {
  const matches = source.match(TEST_CASE_PATTERN);
  return matches ? matches.length : 1;
}

/** 递归收集测试文件。 */
export function discoverTestFiles(options: {
  rootDir: string;
  match?: string;
  maxFiles?: number;
}): DiscoveredTestFile[] {
  const { rootDir, match, maxFiles } = options;
  const collected: DiscoveredTestFile[] = [];
  const walk = (currentDir: string): void => {
    if (maxFiles !== undefined && collected.length >= maxFiles) {
      return;
    }
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (maxFiles !== undefined && collected.length >= maxFiles) {
        return;
      }
      if (entry.isSymbolicLink()) {
        continue;
      }
      const absolutePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          continue;
        }
        walk(absolutePath);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const relativePath = toPosix(path.relative(rootDir, absolutePath));
      if (!isTestFile(relativePath)) {
        continue;
      }
      if (match && !relativePath.includes(match)) {
        continue;
      }
      const source = fs.readFileSync(absolutePath, 'utf8');
      collected.push({
        path: relativePath,
        dirKey: deriveDirectoryKey(relativePath),
        testCount: countTestCases(source),
        sizeBytes: Buffer.byteLength(source, 'utf8'),
      });
    }
  };
  walk(rootDir);
  collected.sort((left, right) => left.path.localeCompare(right.path));
  return collected;
}
