import {
  getScanSignature,
  listLnkEntries,
  resolveScanSources,
} from '../desktopLnkScan';

// 模拟注册表查询返回空（触发桌面路径降级）
jest.mock('child_process', () => ({
  execFile: jest.fn((_cmd: string, _args: string[], cb: (err: Error | null, stdout: string) => void) =>
    cb(null, ''),
  ),
}));

jest.mock('os', () => ({
  homedir: () => 'C:\\Users\\Tester',
}));

// 内存文件系统：目录 -> 条目（isDir 标注文件夹）
const memFs: Record<string, { name: string; isDir: boolean; mtimeMs: number }[]> = {
  'C:\\Users\\Tester\\Desktop': [{ name: 'a.lnk', isDir: false, mtimeMs: 1 }],
  'C:\\Users\\Tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs': [
    { name: 'Sub', isDir: true, mtimeMs: 1 },
  ],
  'C:\\Users\\Tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Sub': [
    { name: 'b.lnk', isDir: false, mtimeMs: 2 },
  ],
};

jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    promises: {
      readdir: jest.fn(async (dir: string, options?: { withFileTypes?: boolean }) => {
        const entries = memFs[dir] ?? [];
        if (options?.withFileTypes) {
          return entries.map((e) => ({
            name: e.name,
            isDirectory: () => !!e.isDir,
            isFile: () => !e.isDir,
          }));
        }
        return entries.map((e) => e.name);
      }),
      stat: jest.fn(async (p: string) => {
        const dirs = Object.keys(memFs).sort((a, b) => b.length - a.length);
        const base = dirs.find((d) => p.startsWith(d)) ?? '';
        const name = base ? p.slice(base.length + 1) : p;
        const entry = (memFs[base] ?? []).find((e) => e.name === name);
        return {
          isDirectory: () => !!entry?.isDir,
          isFile: () => !entry?.isDir,
          mtimeMs: entry?.mtimeMs ?? 0,
        };
      }),
    },
  };
});

describe('resolveScanSources', () => {
  test('返回 4 来源：桌面 + 公共桌面 + 用户开始菜单 + 公共开始菜单', async () => {
    const sources = await resolveScanSources();
    expect(sources.map((s) => s.id)).toEqual([
      'userDesktop',
      'publicDesktop',
      'userStartMenu',
      'publicStartMenu',
    ]);
  });

  test('桌面来源仅在顶层（depth 0）', async () => {
    const sources = await resolveScanSources();
    expect(sources.find((s) => s.id === 'userDesktop')?.depth).toBe(0);
    expect(sources.find((s) => s.id === 'publicDesktop')?.depth).toBe(0);
  });

  test('注册表查询失败时桌面路径降级为 homedir/Desktop', async () => {
    const sources = await resolveScanSources();
    const userDesktop = sources.find((s) => s.id === 'userDesktop');
    expect(userDesktop?.dir).toBe('C:\\Users\\Tester\\Desktop');
  });

  test('开始菜单来源深度大于 0（递归子目录）', async () => {
    const sources = await resolveScanSources();
    expect(sources.find((s) => s.id === 'userStartMenu')?.depth).toBeGreaterThan(0);
    expect(sources.find((s) => s.id === 'publicStartMenu')?.depth).toBeGreaterThan(0);
  });
});

describe('listLnkEntries', () => {
  test('桌面来源仅列取顶层 .lnk（不含子目录）', async () => {
    const entries = await listLnkEntries({
      id: 'userDesktop',
      dir: 'C:\\Users\\Tester\\Desktop',
      depth: 0,
    });
    expect(entries.map((e) => e.path)).toEqual(['C:\\Users\\Tester\\Desktop\\a.lnk']);
  });

  test('开始菜单来源递归子目录中的 .lnk', async () => {
    const entries = await listLnkEntries({
      id: 'userStartMenu',
      dir: 'C:\\Users\\Tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs',
      depth: 32,
    });
    expect(entries.map((e) => e.path)).toEqual([
      'C:\\Users\\Tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Sub\\b.lnk',
    ]);
  });

  test('目录不存在返回空数组（容错不抛错）', async () => {
    const entries = await listLnkEntries({
      id: 'userStartMenu',
      dir: 'C:\\NotExist',
      depth: 32,
    });
    expect(entries).toEqual([]);
  });
});

describe('getScanSignature', () => {
  test('对输入顺序不敏感（排序后哈希）', () => {
    const a = getScanSignature([
      { path: 'p2', mtimeMs: 2, source: 'userDesktop' },
      { path: 'p1', mtimeMs: 1, source: 'userDesktop' },
    ]);
    const b = getScanSignature([
      { path: 'p1', mtimeMs: 1, source: 'userDesktop' },
      { path: 'p2', mtimeMs: 2, source: 'userDesktop' },
    ]);
    expect(a).toBe(b);
  });

  test('mtime 不同则签名不同', () => {
    const a = getScanSignature([{ path: 'p1', mtimeMs: 1, source: 'userDesktop' }]);
    const b = getScanSignature([{ path: 'p1', mtimeMs: 2, source: 'userDesktop' }]);
    expect(a).not.toBe(b);
  });
});