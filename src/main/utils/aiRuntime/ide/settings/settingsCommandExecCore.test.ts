// info 设置命令执行计划：Windows .exe 优先、.cmd/.bat 经 ComSpec 安全包装
import { join } from 'node:path';
import { resolveSettingCommandExecution } from './settingsCommandExecCore';

// info 桩 PATH 与 ComSpec
const WINDOWS_ENV: NodeJS.ProcessEnv = {
  Path: 'C:\\tools;"C:\\Program Files\\Cloud"',
  ComSpec: 'C:\\Windows\\System32\\cmd.exe',
};

describe('settingsCommandExecCore', () => {
  it('非 Windows 原样返回命令与参数', () => {
    const plan = resolveSettingCommandExecution(
      { command: 'aws', args: ['s3', 'ls'] },
      { platform: 'linux', env: WINDOWS_ENV },
    );
    expect(plan).toEqual({ command: 'aws', args: ['s3', 'ls'], viaCmdShell: false });
  });

  it('Windows 优先解析 PATH 中的 .exe', () => {
    const exePath = join('C:\\Program Files\\Cloud', 'aws.exe');
    const plan = resolveSettingCommandExecution(
      { command: 'aws', args: ['s3', 'ls'] },
      {
        platform: 'win32',
        env: WINDOWS_ENV,
        fileExists: (candidate) => candidate === exePath,
      },
    );
    expect(plan).toEqual({ command: exePath, args: ['s3', 'ls'], viaCmdShell: false });
  });

  it('无 .exe 时 .cmd 经 ComSpec /d /s /c 包装', () => {
    const cmdPath = join('C:\\tools', 'aws.cmd');
    const plan = resolveSettingCommandExecution(
      { command: 'aws', args: ['s3', 'ls'] },
      {
        platform: 'win32',
        env: WINDOWS_ENV,
        fileExists: (candidate) => candidate === cmdPath,
      },
    );
    expect(plan.command).toBe('C:\\Windows\\System32\\cmd.exe');
    expect(plan.viaCmdShell).toBe(true);
    expect(plan.args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
    expect(plan.args[3]).toBe(`""${cmdPath}" "s3" "ls""`);
  });

  it('无 .exe 时 .bat 同样经 ComSpec 包装', () => {
    const batPath = join('C:\\tools', 'vault.bat');
    const plan = resolveSettingCommandExecution(
      { command: 'vault', args: ['kv', 'get', 'secret/app'] },
      {
        platform: 'win32',
        env: WINDOWS_ENV,
        fileExists: (candidate) => candidate === batPath,
      },
    );
    expect(plan.viaCmdShell).toBe(true);
    expect(plan.args[3]).toContain(`"${batPath}"`);
  });

  it('包装参数转义双引号并保留空格', () => {
    const cmdPath = join('C:\\tools', 'op.cmd');
    const plan = resolveSettingCommandExecution(
      { command: 'op', args: ['read', 'a b', 'x"y'] },
      {
        platform: 'win32',
        env: WINDOWS_ENV,
        fileExists: (candidate) => candidate === cmdPath,
      },
    );
    const line = plan.args[3] ?? '';
    expect(line).toContain('"a b"');
    expect(line).toContain('"x""y"');
    expect(line.startsWith('"')).toBe(true);
    expect(line.endsWith('"')).toBe(true);
  });

  it('包装参数含百分号时失败关闭（cmd 引号内仍展开变量）', () => {
    const cmdPath = join('C:\\tools', 'op.cmd');
    expect(() =>
      resolveSettingCommandExecution(
        { command: 'op', args: ['read', '100%PATH%'] },
        {
          platform: 'win32',
          env: WINDOWS_ENV,
          fileExists: (candidate) => candidate === cmdPath,
        },
      ),
    ).toThrow(/percent/);
  });

  it('PATH 未命中时回退原命令', () => {
    const plan = resolveSettingCommandExecution(
      { command: 'aws', args: ['s3', 'ls'] },
      { platform: 'win32', env: WINDOWS_ENV, fileExists: () => false },
    );
    expect(plan).toEqual({ command: 'aws', args: ['s3', 'ls'], viaCmdShell: false });
  });

  it('ComSpec 路径含空格时退回裸 cmd.exe', () => {
    const cmdPath = join('C:\\tools', 'aws.cmd');
    const plan = resolveSettingCommandExecution(
      { command: 'aws', args: ['s3', 'ls'] },
      {
        platform: 'win32',
        env: { Path: 'C:\\tools', ComSpec: 'C:\\Program Files\\cmd.exe' },
        fileExists: (candidate) => candidate === cmdPath,
      },
    );
    expect(plan.command).toBe('cmd.exe');
  });

  it('PATH 键大小写与引号目录均可解析', () => {
    const cmdPath = join('C:\\Program Files\\Cloud', 'gcloud.cmd');
    const plan = resolveSettingCommandExecution(
      { command: 'gcloud', args: ['secrets', 'list'] },
      {
        platform: 'win32',
        env: { PATH: 'C:\\tools;"C:\\Program Files\\Cloud"', ComSpec: 'cmd.exe' },
        fileExists: (candidate) => candidate === cmdPath,
      },
    );
    expect(plan.command).toBe('cmd.exe');
    expect(plan.args[3]).toContain(`"${cmdPath}"`);
  });
});
