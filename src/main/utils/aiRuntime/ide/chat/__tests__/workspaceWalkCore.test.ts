/**
 * workspaceWalkCore 测试：忽略集/点目录、排序、上限、detail、followLinks、错误策略。
 */

import {
  walkWorkspace,
  type WalkDirEntry,
  type WalkIo,
  type WalkRunOptions,
  type WalkStatInfo,
} from '../workspaceWalkCore';

/** 构造目录项 */
function dir(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}
function file(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}
function link(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: true };
}

/** 内存文件系统适配层 */
function makeIo(
  tree: Record<string, WalkDirEntry[]>,
  stats: Record<string, WalkStatInfo> = {},
  unreadable: string[] = [],
): WalkIo {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return {
    readdir: async (target) => {
      const key = norm(target);
      if (unreadable.includes(key)) {
        throw new Error('EACCES');
      }
      return tree[key] ?? [];
    },
    stat: async (target) => stats[norm(target)] ?? { mtimeMs: 0, size: 0, isFile: true },
    join: (...parts) => norm(parts.join('/')),
  };
}

/** 基础遍历选项 */
function opts(overrides: Partial<WalkRunOptions> = {}): WalkRunOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules', '.git'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'unordered',
    ...overrides,
  };
}

const TREE: Record<string, WalkDirEntry[]> = {
  '/ws': [file('b.md'), file('a.ts'), dir('sub'), dir('node_modules'), dir('.hidden'), link('link')],
  '/ws/sub': [file('c.ts')],
  '/ws/node_modules': [file('dep.js')],
  '/ws/.hidden': [file('h.ts')],
  '/ws/link': [file('l.ts')],
};

/** 取文件相对路径列表 */
function rels(entries: Array<{ rel: string; type: string }>): string[] {
  return entries.filter((e) => e.type === 'file').map((e) => e.rel);
}

describe('walkWorkspace', () => {
  it('跳过忽略集目录与点目录/符号链接', async () => {
    const out = await walkWorkspace('/ws', opts(), makeIo(TREE));
    expect(rels(out)).toEqual(['b.md', 'a.ts', 'sub/c.ts']);
  });

  it('includeDotDirs 纳入点目录', async () => {
    const out = await walkWorkspace('/ws', opts({ includeDotDirs: true }), makeIo(TREE));
    expect(rels(out)).toContain('.hidden/h.ts');
  });

  it('order=path 每层按名排序（确定性）', async () => {
    const out = await walkWorkspace('/ws', opts({ order: 'path' }), makeIo(TREE));
    expect(rels(out)).toEqual(['a.ts', 'b.md', 'sub/c.ts']);
  });

  it('maxFiles 截断', async () => {
    const out = await walkWorkspace('/ws', opts({ maxFiles: 1 }), makeIo(TREE));
    expect(rels(out)).toHaveLength(1);
  });

  it('detail=full 为文件补充 mtime/size', async () => {
    const io = makeIo(TREE, { '/ws/a.ts': { mtimeMs: 123, size: 10, isFile: true } });
    const out = await walkWorkspace('/ws', opts({ detail: 'full', order: 'path' }), io);
    const a = out.find((e) => e.rel === 'a.ts');
    expect(a?.mtimeMs).toBe(123);
    expect(a?.size).toBe(10);
  });

  it('followLinks=always 跟随符号链接目录', async () => {
    const out = await walkWorkspace('/ws', opts({ followLinks: 'always' }), makeIo(TREE));
    expect(rels(out)).toContain('link/l.ts');
  });

  it('目录打开错误经 onDirError 上报后继续', async () => {
    const errors: string[] = [];
    const out = await walkWorkspace(
      '/ws',
      opts(),
      makeIo(TREE, {}, ['/ws/sub']),
      (dirPath) => errors.push(dirPath),
    );
    expect(errors).toContain('/ws/sub');
    expect(rels(out)).toContain('a.ts');
  });
});

describe('walkWorkspace gitignore 级联短路', () => {
  it('被忽略目录整棵跳过、被忽略文件不入结果、未配置时行为不变', async () => {
    // info 内存树：根含 a.ts、skip.log、skipme/（目录）、sub/b.ts；skipme 下有 deep.ts
    const io = makeIo({
      '/ws': [file('a.ts'), file('skip.log'), dir('skipme'), dir('sub')],
      '/ws/skipme': [file('deep.ts')],
      '/ws/sub': [file('b.ts')],
    });
    // info 级联桩：仅 skip.log 与 skipme 被忽略
    const cascade = {
      isIgnored: async (rel: string): Promise<boolean> => rel === 'skip.log' || rel === 'skipme',
    };
    const options = opts({ maxFiles: Number.POSITIVE_INFINITY, order: 'path' });
    const withGitignore = await walkWorkspace('/ws', { ...options, gitignore: cascade }, io);
    const relPaths = rels(withGitignore);
    expect(relPaths).toContain('a.ts');
    expect(relPaths).toContain('sub/b.ts');
    expect(relPaths).not.toContain('skip.log');
    expect(relPaths).not.toContain('skipme/deep.ts');

    // info 未配置 gitignore 时行为不变（忽略项全部出现）
    const without = await walkWorkspace('/ws', options, makeIo({
      '/ws': [file('a.ts'), file('skip.log'), dir('skipme'), dir('sub')],
      '/ws/skipme': [file('deep.ts')],
      '/ws/sub': [file('b.ts')],
    }));
    expect(rels(without)).toEqual(expect.arrayContaining(['skip.log', 'skipme/deep.ts']));
  });
});

/** 深树（多层波次，验证输出序与串行 BFS 一致） */
const DEEP_TREE: Record<string, WalkDirEntry[]> = {
  '/ws': [file('r.ts'), dir('d1'), dir('d2')],
  '/ws/d1': [file('d1f.ts'), dir('d1a')],
  '/ws/d2': [file('d2f.ts'), dir('d2a')],
  '/ws/d1/d1a': [file('x.ts')],
  '/ws/d2/d2a': [file('y.ts')],
};

/** 带随机延迟与并发观测的 io（延迟按目录名推导，验证顺序与完成时序无关） */
function makeDelayedIo(
  tree: Record<string, WalkDirEntry[]>,
  delayFor: (target: string) => number,
  onActive?: (active: number) => void,
): WalkIo {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  let active = 0;
  return {
    readdir: async (target) => {
      const key = norm(target);
      active += 1;
      onActive?.(active);
      await new Promise((resolve) => setTimeout(resolve, delayFor(key)));
      active -= 1;
      return tree[key] ?? [];
    },
    stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
    join: (...parts) => norm(parts.join('/')),
  };
}

describe('walkWorkspace 并行遍历（输出与串行 BFS 严格等价）', () => {
  it('随机延迟不影响输出顺序', async () => {
    const io = makeDelayedIo(DEEP_TREE, (t) => (t.length * 7) % 11);
    const out = await walkWorkspace('/ws', opts(), io);
    expect(rels(out)).toEqual(['r.ts', 'd1/d1f.ts', 'd2/d2f.ts', 'd1/d1a/x.ts', 'd2/d2a/y.ts']);
  });

  it('order=path 输出与串行排序等价', async () => {
    const io = makeDelayedIo(TREE, (t) => (t.length * 13) % 9);
    const out = await walkWorkspace('/ws', opts({ order: 'path' }), io);
    expect(rels(out)).toEqual(['a.ts', 'b.md', 'sub/c.ts']);
  });

  it('目录读取并发有界（并行度 ≥2 且 ≤4）', async () => {
    const wide: Record<string, WalkDirEntry[]> = {
      '/ws': Array.from({ length: 8 }, (_, i) => dir(`d${i}`)),
    };
    for (let i = 0; i < 8; i += 1) {
      wide[`/ws/d${i}`] = [file(`f${i}.ts`)];
    }
    let maxActive = 0;
    const io = makeDelayedIo(wide, () => 10, (active) => {
      maxActive = Math.max(maxActive, active);
    });
    const out = await walkWorkspace('/ws', opts(), io);
    expect(rels(out)).toHaveLength(8);
    expect(maxActive).toBeGreaterThanOrEqual(2);
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it('同一波内目录错误按队列序上报', async () => {
    const errors: string[] = [];
    const out = await walkWorkspace(
      '/ws',
      opts(),
      makeIo({ '/ws': [dir('a'), dir('b'), file('z.ts')] }, {}, ['/ws/a', '/ws/b']),
      (dirPath) => errors.push(dirPath),
    );
    expect(errors).toEqual(['/ws/a', '/ws/b']);
    expect(rels(out)).toEqual(['z.ts']);
  });
});

describe('walkWorkspace 流式有序产出', () => {
  it('首结果在整轮遍历结束前到达，且顺序稳定', async () => {
    const wide: Record<string, WalkDirEntry[]> = {
      '/ws': Array.from({ length: 8 }, (_, i) => dir(`d${i}`)),
    };
    for (let i = 0; i < 8; i += 1) {
      wide[`/ws/d${i}`] = [file(`f${i}.ts`)];
    }
    const batches: string[][] = [];
    const startedAt = Date.now();
    let firstBatchAt = 0;
    const io = makeDelayedIo(wide, () => 20);
    const out = await walkWorkspace(
      '/ws',
      opts({ onEntries: (entries) => {
        if (entries.length === 0) {
          return;
        }
        if (firstBatchAt === 0) {
          firstBatchAt = Date.now();
        }
        batches.push(entries.map((entry) => entry.rel));
      } }),
      io,
    );
    const elapsed = Date.now() - startedAt;
    // info 首结果的到达时间必须早于整轮结束时间
    expect(firstBatchAt).toBeGreaterThan(0);
    expect(firstBatchAt - startedAt).toBeLessThan(elapsed);
    expect(batches.flat()).toEqual(['d0/f0.ts', 'd1/f1.ts', 'd2/f2.ts', 'd3/f3.ts', 'd4/f4.ts', 'd5/f5.ts', 'd6/f6.ts', 'd7/f7.ts']);
    expect(rels(out)).toEqual(batches.flat());
  });

  it('预读去重：每个目录只读取一次，输出无重复路径', async () => {
    const tree: Record<string, WalkDirEntry[]> = {
      '/ws': [dir('d0'), dir('d1'), file('a.ts'), file('a.ts')],
      '/ws/d0': [dir('deep'), file('d0.ts'), file('d0.ts')],
      '/ws/d1': [file('d1.ts')],
      '/ws/d0/deep': [file('deep.ts')],
    };
    const readCount = new Map<string, number>();
    const io = makeDelayedIo(tree, () => 5);
    const originalReaddir = io.readdir;
    io.readdir = async (target) => {
      const key = target.replace(/\\/g, '/');
      readCount.set(key, (readCount.get(key) ?? 0) + 1);
      return originalReaddir(target);
    };
    const out = await walkWorkspace('/ws', opts({ readAhead: 'always', order: 'path' }), io);
    const relsOut = rels(out);
    expect(relsOut).toEqual(['a.ts', 'd0/d0.ts', 'd1/d1.ts', 'd0/deep/deep.ts']);
    expect(new Set(relsOut).size).toBe(relsOut.length);
    expect([...readCount.values()]).toEqual(expect.arrayContaining([1]));
    expect([...readCount.values()].every((count) => count === 1)).toBe(true);
  });

  it('流式回调遵守 gitignore 规则，最终结果与不回调一致', async () => {
    const io = makeIo({
      '/ws': [file('a.ts'), file('skip.log'), dir('skipme'), dir('sub')],
      '/ws/skipme': [file('deep.ts')],
      '/ws/sub': [file('b.ts')],
    });
    const cascade = {
      isIgnored: async (rel: string): Promise<boolean> => rel === 'skip.log' || rel === 'skipme',
    };
    const streamed: string[] = [];
    const out = await walkWorkspace(
      '/ws',
      opts({
        order: 'path',
        gitignore: cascade,
        onEntries: (entries) => {
          streamed.push(...entries.filter((entry) => entry.type === 'file').map((entry) => entry.rel));
        },
      }),
      io,
    );
    expect(streamed).toEqual(['a.ts', 'sub/b.ts']);
    expect(rels(out)).toEqual(streamed);
    expect(streamed).not.toContain('skip.log');
    expect(streamed).not.toContain('skipme/deep.ts');
  });
});
