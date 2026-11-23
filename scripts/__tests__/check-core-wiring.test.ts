import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  CORE_WIRING_WHITELIST,
  findUnwired,
  inspectWiring,
} from '../check-core-wiring';

/** 创建临时源文件 */
function writeSource(root: string, relativePath: string, content: string): void {
  const target = path.join(root, relativePath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
}

describe('check-core-wiring', () => {
  it('仅被测试引用时报告未接线', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    try {
      writeSource(root, 'src/core/fooCore.ts', 'export const foo = 1;\n');
      writeSource(root, 'src/core/__tests__/foo.test.ts', "import { foo } from '../fooCore';\n");
      const result = findUnwired(root, ['src/core'], {});
      expect(result).toEqual(['src/core/fooCore.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('生产文件引用后视为已接线', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    try {
      writeSource(root, 'src/core/fooCore.ts', 'export const foo = 1;\n');
      writeSource(root, 'src/core/__tests__/foo.test.ts', "import { foo } from '../fooCore';\n");
      writeSource(root, 'src/app.ts', "import { foo } from './core/fooCore';\n");
      expect(findUnwired(root, ['src/core'], {})).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('白名单条目需带理由，命中时不再报告未接线', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    try {
      writeSource(root, 'src/core/fooCore.ts', 'export const foo = 1;\n');
      writeSource(root, 'src/core/__tests__/foo.test.ts', "import { foo } from '../fooCore';\n");
      const whitelist = { 'src/core/fooCore.ts': '仅单测锚定的语义核心' };
      const report = inspectWiring(root, ['src/core'], whitelist);
      expect(report.unwired).toEqual([]);
      expect(report.whitelisted).toEqual([
        { path: 'src/core/fooCore.ts', reason: '仅单测锚定的语义核心' },
      ]);
      expect(report.problems).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('白名单条目已接线或文件不存在时暴露失效问题', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    try {
      writeSource(root, 'src/core/fooCore.ts', 'export const foo = 1;\n');
      writeSource(root, 'src/core/__tests__/foo.test.ts', "import { foo } from '../fooCore';\n");
      writeSource(root, 'src/app.ts', "import { foo } from './core/fooCore';\n");
      const whitelist = {
        'src/core/fooCore.ts': '已接线，应清理白名单',
        'src/core/missingCore.ts': '文件已删除，应清理白名单',
      };
      const report = inspectWiring(root, ['src/core'], whitelist);
      expect(report.unwired).toEqual([]);
      expect(report.whitelisted).toEqual([]);
      expect(report.problems.map((item) => item.path).sort()).toEqual([
        'src/core/fooCore.ts',
        'src/core/missingCore.ts',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('白名单缺少理由时暴露问题（禁止静默忽略）', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    try {
      writeSource(root, 'src/core/fooCore.ts', 'export const foo = 1;\n');
      writeSource(root, 'src/core/__tests__/foo.test.ts', "import { foo } from '../fooCore';\n");
      const report = inspectWiring(root, ['src/core'], { 'src/core/fooCore.ts': '   ' });
      // info 空理由条目不生效，文件仍作为真实未接线暴露
      expect(report.unwired).toEqual(['src/core/fooCore.ts']);
      expect(report.whitelisted).toEqual([]);
      expect(report.problems).toEqual([
        { path: 'src/core/fooCore.ts', message: '白名单缺少理由' },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('内置白名单条目均为规范性路径且带明确理由', () => {
    for (const [entryPath, reason] of Object.entries(CORE_WIRING_WHITELIST)) {
      expect(entryPath.includes('\\')).toBe(false);
      expect(reason.trim().length).toBeGreaterThan(0);
    }
  });
});
