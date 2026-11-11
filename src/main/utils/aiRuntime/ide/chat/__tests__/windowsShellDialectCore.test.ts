/**
 * windowsShellDialectCore 单测：按 GNU / cmd 标记判定 Windows 命令方言。
 */

import { resolveWindowsShellDialect } from '../windowsShellDialectCore';
import { describeWindowsShellChoice } from '../windowsShellChoiceCore';

describe('resolveWindowsShellDialect · cmd 方言', () => {
  it.each([
    'find /c /v ""',
    'find /c chrome',
    'find /c',
    'find BANANA /i f.txt',
    'find a f.txt /c',
    'find /off x f.txt g.txt',
    'find /?',
    'sort /r',
    'sort data.txt /r',
    'sort /REC 4096 /o out.txt',
    'sort /+3 in.txt',
    'timeout /t 5',
    'timeout 5 /nobreak',
    'timeout /T -1 /nobreak',
    'whoami /all',
    'whoami /groups',
    'whoami /fo csv /nh',
  ])('%s → cmd', (line) => {
    expect(resolveWindowsShellDialect(line, 'win32')).toBe('cmd');
  });
});

describe('resolveWindowsShellDialect · GNU 方言', () => {
  it.each([
    // GNU 标记优先
    'find /c -name x',
    'find /c ( -name x )',
    'find /c -x',
    'sort -r /r',
    // 操作数超过程序上限
    'timeout 5 sort /t x',
    'sort a.txt b.txt /r',
    'whoami /all extra',
    // 无 cmd 标记
    'find /c/Users -name x',
    'find . -name x',
    'find test',
    'sort /tmp/data.txt',
    'sort /x',
    'sort /+ in.txt',
    'timeout 5 sleep 10',
    'whoami',
    'whoami /us',
    'hostname /a',
    'ls /c',
    'echo hi',
    // 盘符路径不作为开关
    'find C:\\a -name x',
    'sort c:/a',
    // PowerShell 作为普通子命令调用
    "powershell -c 'Get-ChildItem'",
  ])('%s → gnu', (line) => {
    expect(resolveWindowsShellDialect(line, 'win32')).toBe('gnu');
  });
});

describe('resolveWindowsShellDialect · 边界', () => {
  it('引号内的操作数不当作开关', () => {
    expect(resolveWindowsShellDialect('find "/c" -name x', 'win32')).toBe('gnu');
    expect(resolveWindowsShellDialect('find /c "search string"', 'win32')).toBe('cmd');
  });

  it('程序名大小写与 .exe 后缀不影响判定', () => {
    expect(resolveWindowsShellDialect('WHOAMI /all', 'win32')).toBe('cmd');
    expect(resolveWindowsShellDialect('sort.exe /r', 'win32')).toBe('cmd');
  });

  it('非 win32 平台固定返回 gnu', () => {
    expect(resolveWindowsShellDialect('find /c /v ""', 'linux')).toBe('gnu');
    expect(resolveWindowsShellDialect('sort /r', 'darwin')).toBe('gnu');
  });
});

describe('describeWindowsShellChoice · 提示与决定一致', () => {
  it('Git Bash 可用且命令为 GNU 方言时不提示', () => {
    expect(
      describeWindowsShellChoice({ isWin: true, bashPath: 'C:/Git/bash.exe', dialect: 'gnu', useCmd: false }),
    ).toBe('');
  });

  it('Git Bash 可用但命令为 cmd 方言时说明改走 cmd.exe', () => {
    expect(
      describeWindowsShellChoice({ isWin: true, bashPath: 'C:/Git/bash.exe', dialect: 'cmd', useCmd: true }),
    ).toContain('cmd.exe');
  });

  it('未找到 Git Bash 时说明 shell 与方言', () => {
    expect(
      describeWindowsShellChoice({ isWin: true, bashPath: null, dialect: 'cmd', useCmd: true }),
    ).toContain('cmd 语法');
    expect(
      describeWindowsShellChoice({ isWin: true, bashPath: null, dialect: 'gnu', useCmd: true }),
    ).toContain('POSIX');
  });

  it('非 Windows 平台不提示', () => {
    expect(
      describeWindowsShellChoice({ isWin: false, bashPath: null, dialect: 'gnu', useCmd: false }),
    ).toBe('');
  });
});
