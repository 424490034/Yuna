/**
 * grepPathResolve 测试：路径归一化（引号/前导冒号/@/file:///Unicode 空格/扩展前缀/~ /盘符别名）、
 * 形态判定（glob / 盘符相对）、以及 path 入参的存在性分区与字面优先。
 */

import path from 'node:path';

import {
  expandPath,
  hasGlobPathChars,
  isDriveRelativePath,
  resolveGrepPathInput,
  type PathInputContext,
  type PathProbeResult,
} from '../grepPathResolve';

const posix: PathInputContext = { home: '/home/u', platform: 'linux', wsl: false };
const win: PathInputContext = { home: 'C:\\Users\\u', platform: 'win32', wsl: false };

describe('expandPath 归一化', () => {
  it('去外层双引号 + trim', () => {
    expect(expandPath('  "src/a.ts"  ', posix)).toBe('src/a.ts');
    expect(expandPath('src/a.ts', posix)).toBe('src/a.ts');
  });

  it('剥离前导偶发冒号', () => {
    expect(expandPath(':/abs/path', posix)).toBe('/abs/path');
    expect(expandPath(':./rel', posix)).toBe('./rel');
  });

  it('@ 前缀归一（仅绝对/~ 形态；保留字面 @ 文件名）', () => {
    expect(expandPath('@/abs/x', posix)).toBe('/abs/x');
    expect(expandPath('@my-file.txt', posix)).toBe('@my-file.txt');
  });

  it('Unicode 空格归一为普通空格', () => {
    expect(expandPath('a\u00A0b\u3000c', posix)).toBe('a b c');
  });

  it('Win32 扩展长度前缀剥离', () => {
    expect(expandPath('\\\\?\\D:\\x', win)).toBe('D:\\x');
  });

  it('~ 展开', () => {
    expect(expandPath('~/x', posix)).toBe('/home/u/x');
    expect(expandPath('~', posix)).toBe('/home/u');
  });

  it('盘符别名互换（win32: /c、/mnt/c → C:\\；WSL: C:\\ → /mnt/c）', () => {
    expect(expandPath('/c/Users/x', win)).toBe('C:\\Users\\x');
    expect(expandPath('/mnt/c/Users/x', win)).toBe('C:\\Users\\x');
    expect(expandPath('C:\\Users\\x', { home: '/home/u', platform: 'linux', wsl: true })).toBe('/mnt/c/Users/x');
  });

  it('file:// URL 归一（仅 win32 宿主断言，规避 fileURLToPath 宿主差异）', () => {
    if (process.platform !== 'win32') {
      return;
    }
    expect(expandPath('file:///D:/code/x.ts', win)).toBe('D:\\code\\x.ts');
  });
});

describe('形态判定', () => {
  it('hasGlobPathChars（* ? [ {）', () => {
    expect(hasGlobPathChars('src/**/*.ts')).toBe(true);
    expect(hasGlobPathChars('apps/[id]/page.tsx')).toBe(true);
    expect(hasGlobPathChars('src/a.ts')).toBe(false);
    expect(hasGlobPathChars('src/util')).toBe(false);
  });

  it('isDriveRelativePath（裸 D: / D:foo）', () => {
    expect(isDriveRelativePath('D:')).toBe(true);
    expect(isDriveRelativePath('D:foo')).toBe(true);
    expect(isDriveRelativePath('D:\\foo')).toBe(false);
    expect(isDriveRelativePath('D:/foo')).toBe(false);
  });
});

describe('resolveGrepPathInput 存在性分区', () => {
  // info 归一/解析基于宿主 path，用宿主 path.resolve 构造期望键，规避 win/posix 漂移
  const canon = (p: string): string => path.resolve(p).replace(/\\/g, '/');
  const makeProbe = (existing: string[]): ((abs: string) => Promise<PathProbeResult>) => {
    const set = new Set(existing.map(canon));
    return async (abs) => (set.has(canon(abs)) ? 'exists' : 'missing');
  };

  it('位置条目全部不存在 → missing 覆盖全部', async () => {
    const r = await resolveGrepPathInput('/nope/a.ts', ['/w'], posix, makeProbe([]));
    expect(r.locationEntries).toEqual(['/nope/a.ts']);
    expect(r.missing).toEqual(['/nope/a.ts']);
  });

  it('相对条目在任一存在（参考根）即非缺失', async () => {
    const refAbs = path.resolve('/ref', 'src/a.ts');
    const r = await resolveGrepPathInput('src/a.ts', ['/w', '/ref'], posix, makeProbe([refAbs]));
    expect(r.locationEntries).toEqual(['src/a.ts']);
    expect(r.missing).toEqual([]);
  });

  it('绝对条目越界（不在任何根内）→ 缺失', async () => {
    const wAbs = path.resolve('/w', 'src/a.ts');
    const r = await resolveGrepPathInput('src/a.ts;/other/b.ts', ['/w'], posix, makeProbe([wAbs]));
    expect(r.missing).toEqual(['/other/b.ts']);
  });

  it('glob 条目跳过存在性硬校验', async () => {
    const r = await resolveGrepPathInput('src/**/*.ts', ['/w'], posix, makeProbe([]));
    expect(r.locationEntries).toEqual([]);
    expect(r.missing).toEqual([]);
  });

  it('盘符相对（D:）判定为缺失', async () => {
    const r = await resolveGrepPathInput('D:', ['D:/w'], win, makeProbe([]));
    expect(r.missing).toEqual(['D:']);
  });

  it('选择器随条目保留，基路径用于存在性', async () => {
    const wAbs = path.resolve('/w', 'src/a.ts');
    const r = await resolveGrepPathInput('src/a.ts:50-100', ['/w'], posix, makeProbe([wAbs]));
    expect(r.path).toBe('src/a.ts:50-100');
    expect(r.locationEntries).toEqual(['src/a.ts']);
    expect(r.missing).toEqual([]);
  });

  it('!glob 排除条目不做存在性硬校验', async () => {
    const pattern = await resolveGrepPathInput('!*.test.ts', ['/w'], posix, makeProbe([]));
    expect(pattern.locationEntries).toEqual([]);
    expect(pattern.missing).toEqual([]);
    // info 无 glob 元字符的目录排除项同样按排除处理，不能误报缺失
    const folder = await resolveGrepPathInput('!vendor', ['/w'], posix, makeProbe([]));
    expect(folder.locationEntries).toEqual([]);
    expect(folder.missing).toEqual([]);
  });

  it('字面存在的 !name 路径仍按位置条目检索', async () => {
    const literalAbs = path.resolve('/w', '!vendor');
    const r = await resolveGrepPathInput('!vendor', ['/w'], posix, makeProbe([literalAbs]));
    expect(r.locationEntries).toEqual(['!vendor']);
    expect(r.missing).toEqual([]);
  });

  it('缺省 path 为 `.` 且视为存在', async () => {
    const rootAbs = path.resolve('/w', '.');
    const r = await resolveGrepPathInput(undefined, ['/w'], posix, makeProbe([rootAbs]));
    expect(r.locationEntries).toEqual(['.']);
    expect(r.missing).toEqual([]);
  });
});
