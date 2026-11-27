/**
 * 字符串块加载与 @import 链式判环测试：
 * - LRU(256) 命中刷新、超限淘汰最久未使用、缺失结果复用；
 * - 环快速失败并给出完整链路；
 * - 兄弟分支重复引用同一文件可再次展开（仅祖先链算环）。
 */

import { describe, expect, it } from '@jest/globals';

import {
  AT_IMPORT_READER_CACHE_MAX,
  createStringBlockReader,
  expandAtImports,
} from '../atImportExpandCore';

/** 构造带读取计数的内存读取器 */
function countingReader(files: Record<string, string>): {
  read: (absPath: string) => string | null;
  reads: string[];
} {
  const reads: string[] = [];
  /** 统一正斜杠键，保证 Windows 下路径分隔符差异不影响夹具命中 */
  const normalized = new Map(
    Object.entries(files).map(([key, value]) => [key.replace(/\\/g, '/'), value]),
  );
  return {
    reads,
    read: (absPath: string): string | null => {
      const key = absPath.replace(/\\/g, '/');
      reads.push(key);
      const hit = normalized.get(key);
      return hit === undefined ? null : hit;
    },
  };
}

describe('字符串块加载器 LRU(256)', () => {
  it('容量常量为 256', () => {
    expect(AT_IMPORT_READER_CACHE_MAX).toBe(256);
  });

  it('命中不重复读盘，缺失结果同样复用', () => {
    const { read, reads } = countingReader({ 'D:/w/a.md': 'A' });
    const loader = createStringBlockReader(read);
    expect(loader.read('D:/w/a.md')).toBe('A');
    expect(loader.read('D:/w/a.md')).toBe('A');
    expect(loader.read('D:/w/missing.md')).toBeNull();
    expect(loader.read('D:/w/missing.md')).toBeNull();
    expect(reads).toEqual(['D:/w/a.md', 'D:/w/missing.md']);
    expect(loader.cacheSize()).toBe(2);
  });

  it('超过容量淘汰最久未使用项', () => {
    const { read, reads } = countingReader({});
    const loader = createStringBlockReader(read, 2);
    loader.read('D:/w/a.md');
    loader.read('D:/w/b.md');
    // info 命中 a 刷新访问序，随后插入 c 应淘汰 b
    loader.read('D:/w/a.md');
    loader.read('D:/w/c.md');
    expect(loader.cacheSize()).toBe(2);
    reads.length = 0;
    loader.read('D:/w/a.md');
    loader.read('D:/w/b.md');
    expect(reads).toEqual(['D:/w/b.md']);
  });

  it('清空缓存后重新读盘', () => {
    const { read, reads } = countingReader({ 'D:/w/a.md': 'A' });
    const loader = createStringBlockReader(read);
    loader.read('D:/w/a.md');
    loader.clear();
    expect(loader.cacheSize()).toBe(0);
    loader.read('D:/w/a.md');
    expect(reads).toEqual(['D:/w/a.md', 'D:/w/a.md']);
  });
});

describe('@import 链式判环', () => {
  it('环快速失败并给出完整链路，不读取环目标', () => {
    const { read, reads } = countingReader({ 'D:/w/b.md': 'B\n@a.md' });
    const result = expandAtImports('@b.md', 'D:/w', read, { sourcePath: 'D:/w/a.md' });
    expect(result.content).toBe('B\n@a.md');
    expect(reads).toEqual(['D:/w/b.md']);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('环路');
    expect(result.warnings[0]).toContain('a.md -> b.md -> a.md');
  });

  it('兄弟分支重复引用同一文件会各自展开', () => {
    const { read } = countingReader({
      'D:/w/b.md': 'B\n@shared.md',
      'D:/w/c.md': 'C\n@shared.md',
      'D:/w/shared.md': 'SHARED',
    });
    const result = expandAtImports('@b.md\n@c.md', 'D:/w', read, { sourcePath: 'D:/w/a.md' });
    expect(result.content).toBe('B\nSHARED\nC\nSHARED');
    expect(result.warnings).toEqual([]);
  });

  it('自引用直接按链路失败', () => {
    const { read, reads } = countingReader({});
    const result = expandAtImports('@a.md', 'D:/w', read, { sourcePath: 'D:/w/a.md' });
    expect(result.content).toBe('@a.md');
    expect(reads).toEqual([]);
    expect(result.warnings[0]).toContain('a.md -> a.md');
  });
});
