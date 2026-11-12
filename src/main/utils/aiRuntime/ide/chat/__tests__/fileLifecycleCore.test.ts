// info fileLifecycleCore 单测：写守卫、路径守卫、目录分页、错误格式化与摘要文本
import * as path from 'path';

import {
  evaluatePathGuard,
  evaluateWriteGuard,
  fileToolError,
  formatCopySummary,
  formatDeleteSummary,
  formatFileToolError,
  formatMkdirSummary,
  formatMoveSummary,
  paginateDirEntries,
  type ListDirEntry,
} from '../fileLifecycleCore';

// info 主根与额外根：Windows 下统一转 path 形式以保证 resolve 一致
const WORKSPACE_ROOT = path.resolve('D:/code/me/yuan-platform');
const EXTRA_ROOT = path.resolve('E:/ref/repo');

// info 构造目录条目
function entry(name: string, kind: ListDirEntry['kind'], size?: number): ListDirEntry {
  return size === undefined ? { name, kind } : { name, kind, size };
}

describe('evaluateWriteGuard 写守卫', () => {
  it('既有文件未读当前版本 -> read_required', () => {
    const result = evaluateWriteGuard({ targetExists: true, seenCurrentVersion: false });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('read_required');
    }
  });

  it('既有文件已读当前版本 -> ok', () => {
    const result = evaluateWriteGuard({ targetExists: true, seenCurrentVersion: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.requiresRead).toBe(false);
    }
  });

  it('新建文件 -> ok', () => {
    const result = evaluateWriteGuard({
      targetExists: false,
      seenCurrentVersion: false,
      isNewFile: true,
    });
    expect(result.ok).toBe(true);
  });
});

describe('evaluatePathGuard 路径守卫', () => {
  it('主根内路径 -> ok 且 relativePath 用 / 分隔', () => {
    const target = path.join(WORKSPACE_ROOT, 'src', 'app.ts');
    const result = evaluatePathGuard({ absPath: target, workspaceRoot: WORKSPACE_ROOT });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.relativePath).toBe('src/app.ts');
    }
  });

  it('额外可写根内路径 -> ok 且相对额外根', () => {
    const target = path.join(EXTRA_ROOT, 'docs', 'a.md');
    const result = evaluatePathGuard({
      absPath: target,
      workspaceRoot: WORKSPACE_ROOT,
      writableExtraRoots: [EXTRA_ROOT],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.relativePath).toBe('docs/a.md');
    }
  });

  it('越界路径 -> outside_workspace', () => {
    const target = path.resolve('C:/elsewhere/x.ts');
    const result = evaluatePathGuard({ absPath: target, workspaceRoot: WORKSPACE_ROOT });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('outside_workspace');
    }
  });

  it('MSYS 盘符别名按归一后的盘符判定（win32）', () => {
    // info 非 Windows 平台不做盘符归一，跳过
    if (process.platform !== 'win32') {
      return;
    }
    const result = evaluatePathGuard({
      absPath: '/c/Users/u/proj/src/a.ts',
      workspaceRoot: 'C:\\Users\\u\\proj',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.absPath.replace(/\\/g, '/')).toBe('C:/Users/u/proj/src/a.ts');
      expect(result.value.relativePath).toBe('src/a.ts');
    }
  });

  it('计划保护根命中 -> plan_protected', () => {
    const target = path.join(WORKSPACE_ROOT, 'plan-out', 'p.md');
    const result = evaluatePathGuard({
      absPath: target,
      workspaceRoot: WORKSPACE_ROOT,
      planGuardRoots: [path.join(WORKSPACE_ROOT, 'plan-out')],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('plan_protected');
    }
  });
});

describe('paginateDirEntries 目录分页', () => {
  it('目录优先 + 大小写不敏感排序', () => {
    const entries = [
      entry('zeta.txt', 'file'),
      entry('Beta', 'directory'),
      entry('alpha.txt', 'file'),
    ];
    const page = paginateDirEntries(entries);
    expect(page.entries.map((item) => item.name)).toEqual(['Beta', 'alpha.txt', 'zeta.txt']);
    expect(page.total).toBe(3);
    expect(page.returned).toBe(3);
    expect(page.truncated).toBe(false);
    expect(page.nextOffset).toBeUndefined();
  });

  it('ignore 通配（* 与 ?）大小写不敏感', () => {
    const entries = [
      entry('Node_Modules', 'directory'),
      entry('debug.LOG', 'file'),
      entry('a.txt', 'file'),
      entry('b.txt', 'file'),
    ];
    const page = paginateDirEntries(entries, { ignore: ['node_modules', '*.log', 'a.txt'] });
    expect(page.entries.map((item) => item.name)).toEqual(['b.txt']);
    expect(page.total).toBe(1);
  });

  it('? 单字符通配匹配', () => {
    const entries = [entry('a.md', 'file'), entry('b.md', 'file'), entry('c.txt', 'file')];
    const page = paginateDirEntries(entries, { ignore: ['?.md'] });
    expect(page.entries.map((item) => item.name)).toEqual(['c.txt']);
  });

  it('隐藏条目默认过滤，includeHidden=true 时保留', () => {
    const entries = [entry('.git', 'directory'), entry('src', 'directory')];
    expect(paginateDirEntries(entries).entries.map((item) => item.name)).toEqual(['src']);
    expect(
      paginateDirEntries(entries, { includeHidden: true }).entries.map((item) => item.name),
    ).toEqual(['.git', 'src']);
  });

  it('limit/offset 分页并给出 nextOffset', () => {
    const entries = ['a', 'b', 'c', 'd', 'e'].map((name) => entry(name, 'file'));
    const first = paginateDirEntries(entries, { limit: 2 });
    expect(first.entries.map((item) => item.name)).toEqual(['a', 'b']);
    expect(first.total).toBe(5);
    expect(first.returned).toBe(2);
    expect(first.truncated).toBe(true);
    expect(first.nextOffset).toBe(2);

    const second = paginateDirEntries(entries, { limit: 2, offset: 2 });
    expect(second.entries.map((item) => item.name)).toEqual(['c', 'd']);
    expect(second.nextOffset).toBe(4);

    const last = paginateDirEntries(entries, { limit: 2, offset: 4 });
    expect(last.entries.map((item) => item.name)).toEqual(['e']);
    expect(last.truncated).toBe(false);
    expect(last.nextOffset).toBeUndefined();
  });

  it('limit 上限钳制为 1000，非法 offset 回落 0', () => {
    const entries = ['a', 'b'].map((name) => entry(name, 'file'));
    const page = paginateDirEntries(entries, { limit: 5000, offset: -3 });
    expect(page.entries.map((item) => item.name)).toEqual(['a', 'b']);
    expect(page.returned).toBe(2);
  });
});

describe('formatFileToolError 错误格式化', () => {
  it('包含 errorKind 与 message', () => {
    const text = formatFileToolError(fileToolError('not_found', 'missing file'));
    expect(text).toContain('not_found');
    expect(text).toContain('missing file');
  });

  it('审批拒绝与递归要求有独立 errorKind', () => {
    expect(formatFileToolError(fileToolError('approval_denied', 'denied'))).toContain(
      'approval_denied',
    );
    expect(formatFileToolError(fileToolError('recursive_required', 'recursive'))).toContain(
      'recursive_required',
    );
  });
});

describe('文件操作摘要', () => {
  it('删除/移动/复制/建目录摘要可读', () => {
    expect(formatDeleteSummary('a.ts', 'file')).toContain('a.ts');
    expect(formatMoveSummary('a.ts', 'b.ts')).toContain('a.ts -> b.ts');
    expect(formatCopySummary('a.ts', 'b.ts', 12)).toContain('12 bytes');
    expect(formatMkdirSummary('src/new')).toContain('src/new');
  });
});
