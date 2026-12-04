/**
 * @jest-environment node
 */
// info 插件依赖安装执行测试：固定参数、跳过无依赖、失败上抛

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { installDeclaredDependencies } from '../pluginDependencyInstall';

jest.mock('node:child_process', () => ({
  execFile: jest.fn(),
}));

// info 创建临时插件目录
function pluginDir(manifest: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-exec-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest), 'utf8');
  return dir;
}

describe('installDeclaredDependencies', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('在插件目录执行 production + ignore-scripts 安装', async () => {
    const dir = pluginDir({ dependencies: { alpha: '1.0.0' } });
    (execFile as unknown as jest.Mock).mockImplementation(
      (
        _command: string,
        _args: string[],
        options: { cwd: string },
        callback: (error: Error | null, stdout: string, stderr: string) => void,
      ) => {
        expect(options.cwd).toBe(dir);
        callback(null, '', '');
      },
    );

    const result = await installDeclaredDependencies({ dir, pluginName: 'demo' });
    expect(result).toEqual({ installed: true, skipped: false });

    const call = (execFile as unknown as jest.Mock).mock.calls[0];
    expect(call[1]).toEqual(['install', '--production', '--ignore-scripts']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('额外参数中的脚本开关被剔除后才执行', async () => {
    const dir = pluginDir({ dependencies: { alpha: '1.0.0' } });
    (execFile as unknown as jest.Mock).mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: (error: Error | null, stdout: string, stderr: string) => void,
      ) => callback(null, '', ''),
    );

    await installDeclaredDependencies({
      dir,
      pluginName: 'demo',
      extraArgs: ['--ignore-scripts=false', '--foreground-scripts', '--loglevel=error'],
    });
    const call = (execFile as unknown as jest.Mock).mock.calls[0];
    expect(call[1]).toEqual(['install', '--production', '--ignore-scripts', '--loglevel=error']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('无声明依赖时跳过且不调用安装进程', async () => {
    const dir = pluginDir({ name: 'demo' });
    const result = await installDeclaredDependencies({ dir, pluginName: 'demo' });
    expect(result).toEqual({ installed: false, skipped: true });
    expect(execFile).not.toHaveBeenCalled();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('安装失败时上抛错误供调用方回滚暂存', async () => {
    const dir = pluginDir({ dependencies: { alpha: '1.0.0' } });
    (execFile as unknown as jest.Mock).mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: (error: Error | null, stdout: string, stderr: string) => void,
      ) => callback(new Error('boom'), '', ''),
    );

    await expect(installDeclaredDependencies({ dir, pluginName: 'demo' })).rejects.toThrow(
      '插件 demo 依赖安装失败',
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
