// info npm 全局安装/卸载/版本检测测试（mock 内置 node 与 child_process）

// info Mock 子进程执行（不真实运行 npm）
jest.mock('node:child_process', () => ({
  execFile: jest.fn(),
}));

// info Mock 内置 node 路径（隔离真实文件系统）
jest.mock('../bundledNode', () => ({
  getNodeExecutablePath: jest.fn(() => '/fake/node/node.exe'),
  getNpmCliJsPath: jest.fn(() => '/fake/node/node_modules/npm/bin/npm-cli.js'),
  getCliPrefixDir: jest.fn(() => '/fake/home/.code-cli'),
  getCliBinDir: jest.fn(() => '/fake/home/.code-cli/bin'),
}));

import { execFile } from 'node:child_process';
import { CodeCli } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { installPackage, uninstallPackage, getInstalledVersion, getLatestVersion } from '../packageManager';

const mockExecFile = execFile as unknown as jest.Mock;

describe('installPackage', () => {
  it('使用内置 node 执行 npm install -g --save-exact --prefix', async () => {
    mockExecFile.mockImplementation((_file, _args, _opts, cb) => cb(null, ''));
    const result = await installPackage('@anthropic-ai/claude-code');
    expect(result).toEqual({ ok: true });
    expect(mockExecFile).toHaveBeenCalledWith(
      '/fake/node/node.exe',
      [
        '/fake/node/node_modules/npm/bin/npm-cli.js',
        'install',
        '-g',
        '--save-exact',
        '--prefix',
        '/fake/home/.code-cli',
        '@anthropic-ai/claude-code',
      ],
      expect.anything(),
      expect.anything(),
    );
  });

  it('非零退出返回 ok:false 与错误消息', async () => {
    mockExecFile.mockImplementation((_file, _args, _opts, cb) => cb(new Error('EPERM: operation not permitted')));
    const result = await installPackage('@anthropic-ai/claude-code');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('EPERM');
    }
  });
});

describe('uninstallPackage', () => {
  it('执行 npm uninstall -g --prefix', async () => {
    mockExecFile.mockImplementation((_file, _args, _opts, cb) => cb(null, { stdout: '' }));
    const result = await uninstallPackage('@anthropic-ai/claude-code');
    expect(result).toEqual({ ok: true });
    expect(mockExecFile).toHaveBeenCalledWith(
      '/fake/node/node.exe',
      [
        '/fake/node/node_modules/npm/bin/npm-cli.js',
        'uninstall',
        '-g',
        '--prefix',
        '/fake/home/.code-cli',
        '@anthropic-ai/claude-code',
      ],
      expect.anything(),
      expect.anything(),
    );
  });
});

describe('getInstalledVersion', () => {
  it('执行 <bin>/<executable> --version 并解析首行', async () => {
    mockExecFile.mockImplementation((_file, _args, _opts, cb) => cb(null, '2.0.1\n'));
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const version = await getInstalledVersion(preset);
    expect(version).toBe('2.0.1');
  });

  it('未安装时返回 null', async () => {
    mockExecFile.mockImplementation((_file, _args, _opts, cb) => cb({ code: 'ENOENT' }, ''));
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    expect(await getInstalledVersion(preset)).toBeNull();
  });
});

describe('getLatestVersion', () => {
  it('执行 npm view <pkg> version 获取最新版本', async () => {
    mockExecFile.mockImplementation((_file, _args, _opts, cb) => cb(null, '2.5.0\n'));
    expect(await getLatestVersion('@anthropic-ai/claude-code')).toBe('2.5.0');
  });
});
