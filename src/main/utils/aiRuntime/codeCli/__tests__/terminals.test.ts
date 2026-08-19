// info 终端可用性探测测试（mock execFile 探测命令）

jest.mock('node:child_process', () => ({
  execFile: jest.fn(),
}));

import { execFile } from 'node:child_process';
import { TerminalApp } from '../../../../../shared/types/codeCli';
import { getAvailableTerminals, resetTerminalsCache } from '../terminals';
import { getMacTerminalCommand, getWindowsTerminalCommand } from '../terminalCommands';

const mockExecFile = execFile as unknown as jest.Mock;

describe('getAvailableTerminals', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetTerminalsCache();
    // info 所有探测命令均成功，模拟全部终端可用
    mockExecFile.mockImplementation(
      (_cmd: string, _args: unknown, _opts: unknown, cb: (err: null, out: { stdout: string }) => void) => {
        cb(null, { stdout: '' });
      }
    );
  });

  it('返回可用终端列表（含 CMD 与 PowerShell）', async () => {
    const terminals = await getAvailableTerminals();
    expect(terminals.length).toBeGreaterThan(0);
    const ids = terminals.map((t) => t.id);
    expect(ids).toContain(TerminalApp.CMD);
    expect(ids).toContain(TerminalApp.POWERSHELL);
  });

  it('缓存生效：5 分钟内第二次调用不重新探测', async () => {
    await getAvailableTerminals();
    const callsAfterFirst = mockExecFile.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);
    await getAvailableTerminals();
    expect(mockExecFile.mock.calls.length).toBe(callsAfterFirst);
  });
});

describe('getMacTerminalCommand（macOS 终端启动命令）', () => {
  const directory = '/Users/xu/projects/demo';
  const command = 'claude';
  const envPrefix = 'export ANTHROPIC_API_KEY=sk-123\n';

  it('SYSTEM_DEFAULT 用 osascript do script 在 Terminal 活动窗口执行完整脚本', () => {
    const { command: cmd, args } = getMacTerminalCommand(TerminalApp.SYSTEM_DEFAULT, directory, command, envPrefix);
    expect(cmd).toBe('/bin/sh');
    const shell = args[1];
    expect(shell).toContain('open -na Terminal');
    expect(shell).toContain('do script');
    expect(shell).toContain('export ANTHROPIC_API_KEY=sk-123');
    // info AppleScript 转义后目录 token 为 cd '<dir>'（引号被三层转义，不影响解析）
    expect(shell).toContain('cd');
    expect(shell).toContain('/Users/xu/projects/demo');
    expect(shell).toContain('claude');
  });

  it('ITERM2 用 osascript write text 执行完整脚本（含 cd 与命令）', () => {
    const { command: cmd, args } = getMacTerminalCommand(TerminalApp.ITERM2, directory, command, envPrefix);
    expect(cmd).toBe('/bin/sh');
    const shell = args[1];
    expect(shell).toContain('open -na iTerm');
    expect(shell).toContain('write text');
    expect(shell).toContain('cd');
    expect(shell).toContain('/Users/xu/projects/demo');
    expect(shell).toContain('claude');
  });

  it('TABBY 用 tabby run 命令执行脚本（--working-dir 指定工作目录）', () => {
    const { command: cmd, args } = getMacTerminalCommand(TerminalApp.TABBY, directory, command, envPrefix);
    expect(cmd).toBe('tabby');
    expect(args[0]).toBe('run');
    expect(args).toContain('--working-dir');
    expect(args).toContain(directory);
    expect(args).toContain('zsh');
    expect(args).toContain('-lc');
    const script = args[args.length - 1];
    expect(script).toContain('export ANTHROPIC_API_KEY=sk-123');
    expect(script).toContain('cd');
    expect(script).toContain('/Users/xu/projects/demo');
    expect(script).toContain('claude');
  });
});

describe('getWindowsTerminalCommand（Windows/WSL 终端启动命令）', () => {
  it('WSL 通过 cmd.exe interop 执行 bat 并停留等待退出', () => {
    const directory = 'C:\\Users\\xu\\demo';
    const batPath = 'C:\\Users\\xu\\AppData\\Local\\Temp\\code-cli-abc.bat';
    const { command: cmd, args } = getWindowsTerminalCommand(TerminalApp.WSL, batPath, directory);
    expect(cmd).toBe('wsl.exe');
    expect(args).toContain('--cd');
    const joined = args.join(' ');
    expect(joined).toContain('cmd.exe /c');
    // info bash 双引号内反斜杠需转义（\\ → \），实现按此规则输出，断言同步期望转义后路径
    expect(joined).toContain(batPath.replace(/\\/g, '\\\\'));
    expect(joined).toContain('Press Enter to exit');
  });
});
