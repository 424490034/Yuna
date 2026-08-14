// info 三平台启动器测试（mock spawn/fs/os，验证 win32 bat 生成与防护）

jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

jest.mock('node:fs', () => {
  const actual = jest.requireActual('node:fs');
  return {
    ...actual,
    existsSync: jest.fn(() => true),
    writeFileSync: jest.fn(),
    chmodSync: jest.fn(),
    unlinkSync: jest.fn(),
  };
});

jest.mock('node:os', () => ({
  tmpdir: () => '/fake/tmp',
}));

jest.mock('../bundledNode', () => ({
  getCliBinDir: () => '/fake/home/.code-cli/bin',
}));

import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync, chmodSync } from 'node:fs';
import { launchTool } from '../launcher';

const mockSpawn = spawn as unknown as jest.Mock;
const mockWriteFileSync = writeFileSync as unknown as jest.Mock;

describe('launchTool', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSpawn.mockImplementation(() => {
      const emitter = new EventEmitter();
      process.nextTick(() => emitter.emit('spawn'));
      return emitter;
    });
    (existsSync as jest.Mock).mockReturnValue(true);
  });

  it('win32 生成 bat：chcp 65001 + PATH 注入 ~/.code-cli/bin + 0600，拉起 cmd', async () => {
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
      { PATH: 'C:\\Windows' }
    );
    expect(result).toEqual({ success: true });
    expect(mockWriteFileSync).toHaveBeenCalledTimes(1);
    const [batPath, content] = mockWriteFileSync.mock.calls[0];
    expect(String(content)).toContain('chcp 65001');
    expect(String(content)).toContain('set "PATH=');
    expect(String(content)).toContain('/fake/home/.code-cli/bin');
    expect(chmodSync).toHaveBeenCalledWith(batPath, 0o600);
    expect(mockSpawn).toHaveBeenCalled();
    expect(mockSpawn.mock.calls[0][0]).toBe('cmd.exe');
    expect(mockSpawn.mock.calls[0][1]).toContain('/k');
  });

  it('gemini-cli 附带 --model 参数（安全模型 id）', async () => {
    await launchTool(
      {
        toolId: 'gemini-cli',
        executable: 'gemini',
        directory: 'D:\\work',
        terminal: 'CMD',
        modelId: 'gemini-2.5-pro',
      },
      { PATH: '' }
    );
    const content = String(mockWriteFileSync.mock.calls[0][1]);
    expect(content).toContain('--model gemini-2.5-pro');
  });

  it('darwin gemini-cli 内联脚本附带 --model 参数', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      const result = await launchTool(
        { toolId: 'gemini-cli', executable: 'gemini', directory: '/work', terminal: 'kitty', modelId: 'gemini-2.5-pro' },
        { PATH: '' }
      );
      expect(result.success).toBe(true);
      const args = mockSpawn.mock.calls[0][1] as string[];
      expect(args.join(' ')).toContain('--model gemini-2.5-pro');
      expect(mockWriteFileSync).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('linux gemini-cli 内联脚本附带 --model 参数', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      const result = await launchTool(
        { toolId: 'gemini-cli', executable: 'gemini', directory: '/work', terminal: 'gnome-terminal', modelId: 'gemini-2.5-pro' },
        { PATH: '' }
      );
      expect(result.success).toBe(true);
      const args = mockSpawn.mock.calls[0][1] as string[];
      expect(args.join(' ')).toContain('--model gemini-2.5-pro');
      expect(mockWriteFileSync).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('darwin 非 gemini 工具不追加 --model', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      const result = await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'kitty', modelId: 'claude-sonnet-4' },
        { PATH: '' }
      );
      expect(result.success).toBe(true);
      const args = mockSpawn.mock.calls[0][1] as string[];
      expect(args.join(' ')).not.toContain('--model');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('不安全模型 id 拒绝启动', async () => {
    const result = await launchTool(
      { toolId: 'gemini-cli', executable: 'gemini', directory: 'D:\\work', terminal: 'CMD', modelId: 'x; rm -rf' },
      { PATH: '' }
    );
    expect(result.success).toBe(false);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('工作目录不存在返回失败', async () => {
    (existsSync as jest.Mock).mockReturnValue(false);
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\missing', terminal: 'CMD' },
      { PATH: '' }
    );
    expect(result.success).toBe(false);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('spawn 报错时返回失败消息', async () => {
    mockSpawn.mockImplementation(() => {
      const emitter = new EventEmitter();
      process.nextTick(() => emitter.emit('error', new Error('ENOENT')));
      return emitter;
    });
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
      { PATH: '' }
    );
    expect(result.success).toBe(false);
    expect(result.message).toContain('ENOENT');
  });
});
