import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findUnwired } from '../check-core-wiring';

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
      const result = findUnwired(root, ['src/core']);
      expect(result).toEqual([path.join('src', 'core', 'fooCore.ts')]);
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
      expect(findUnwired(root, ['src/core'])).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
