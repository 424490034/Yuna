// info commandRunawayGuard 单测：盘根/工作区外递归扫描拦截 + 限定范围放行
import { detectRunawayScanCommand } from '../commandRunawayGuard';

const WORKSPACE = 'C:\\repo\\yuan-platform';

describe('detectRunawayScanCommand', () => {
  it('拦截工作区外的 dir /s 递归枚举', () => {
    expect(
      detectRunawayScanCommand('dir /b /s /ad D:\\code\\newchiwan', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('dir /b /s /ad D:\\code', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
  });

  it('拦截 cd 到工作区外后的 dir /s', () => {
    expect(
      detectRunawayScanCommand(
        'cd /d d:\\code && dir /b /s /a git_guard.py install_hooks.py checks.py loki_query',
        { workspaceRoot: WORKSPACE },
      ),
    ).not.toBeNull();
  });

  it('放行工作区内带文件名模式的 dir /s', () => {
    expect(
      detectRunawayScanCommand('dir /s /b *.ts', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
    expect(
      detectRunawayScanCommand('dir /s /b src\\*.ts', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('放行非递归 dir 枚举', () => {
    expect(
      detectRunawayScanCommand('dir /b /ad D:\\code', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('拦截无过滤条件的 find 与盘根 find', () => {
    expect(
      detectRunawayScanCommand('find .', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('find / -name "*.ts"', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('find D:\\code -name "*.ts"', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
  });

  it('放行工作区内带过滤条件的 find', () => {
    expect(
      detectRunawayScanCommand('find src -name "*.ts"', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('拦截 findstr /s 未限定子目录的递归搜索', () => {
    expect(
      detectRunawayScanCommand('findstr /s /i /c:"qiankun" *.ts', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('findstr /s /i /c:"qiankun" src\\*.ts', {
        workspaceRoot: WORKSPACE,
      }),
    ).toBeNull();
  });

  it('拦截未限定路径的 grep -r，放行子目录 grep -r', () => {
    expect(
      detectRunawayScanCommand('grep -r foo .', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('grep -r foo', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('grep -r foo src', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('放行默认遵循 gitignore 的 rg，拦截关闭忽略且无路径的 rg', () => {
    expect(
      detectRunawayScanCommand('rg qiankun', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
    expect(
      detectRunawayScanCommand('rg -uu qiankun', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
  });

  it('拦截 Get-ChildItem -Recurse 盘根，放行限定子目录', () => {
    expect(
      detectRunawayScanCommand('Get-ChildItem -Recurse D:\\', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('Get-ChildItem -Recurse src', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('不误伤普通命令与引号内的文本', () => {
    expect(
      detectRunawayScanCommand('echo "dir /s D:\\"', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
    expect(
      detectRunawayScanCommand('git status', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
    expect(
      detectRunawayScanCommand('dir /b', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('拦截 cd 到工作区外后的相对路径扫描', () => {
    expect(
      detectRunawayScanCommand('cd C:\\Windows && find . -name "*.dll"', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('cd C:\\Windows && dir /s /b System32\\*.dll', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
    expect(
      detectRunawayScanCommand('cd "C:\\Program Files" && dir /s /b *.dll', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
  });

  it('rg 的 -u/-uuu/--unrestricted 同样拦截', () => {
    for (const flag of ['-u', '-uuu', '--unrestricted']) {
      expect(
        detectRunawayScanCommand(`rg ${flag} qiankun`, { workspaceRoot: WORKSPACE }),
      ).not.toBeNull();
    }
  });

  it('findstr /s 允许无分隔符的合法子目录操作数', () => {
    expect(
      detectRunawayScanCommand('findstr /s /c:"x" src', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });

  it('拦截带空格引号路径的工作区外扫描', () => {
    expect(
      detectRunawayScanCommand('dir /s /b "C:\\Program Files\\*.dll"', {
        workspaceRoot: WORKSPACE,
      }),
    ).not.toBeNull();
  });

  it('find . -type f 无名称过滤仍拦截', () => {
    expect(
      detectRunawayScanCommand('find . -type f', { workspaceRoot: WORKSPACE }),
    ).not.toBeNull();
  });

  it('cd 到工作区内子目录后 grep -r . 放行', () => {
    expect(
      detectRunawayScanCommand('cd src && grep -r foo .', { workspaceRoot: WORKSPACE }),
    ).toBeNull();
  });
});
