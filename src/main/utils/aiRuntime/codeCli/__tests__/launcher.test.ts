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

jest.mock('../../../binary/binaryEnv', () => ({
  getMiseShimsDir: () => '/fake/mise/shims',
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
      const emitter = new EventEmitter() as EventEmitter & { unref: () => void };
      // info jsdom 环境的 EventEmitter 无 unref，补一个空实现（detached 句柄释放语义无关断言）
      emitter.unref = () => undefined;
      process.nextTick(() => emitter.emit('spawn'));
      return emitter;
    });
    // info jsdom 的 setTimeout 返回 number 无 unref，替换为返回带 unref 的句柄且不真实计时
    global.setTimeout = jest.fn((_fn: () => void) => {
      return { unref: () => undefined } as unknown as NodeJS.Timeout;
    }) as unknown as typeof setTimeout;
    (existsSync as jest.Mock).mockReturnValue(true);
  });

  it('win32 生成 bat：chcp 65001 + PATH 注入 mise shims + 0600，拉起 cmd', async () => {
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
      { PATH: 'C:\\Windows' }
    );
    expect(result).toEqual({ success: true });
    expect(mockWriteFileSync).toHaveBeenCalledTimes(1);
    const [batPath, content] = mockWriteFileSync.mock.calls[0];
    expect(String(content)).toContain('chcp 65001');
    expect(String(content)).toContain('set "PATH=');
    expect(String(content)).toContain('/fake/mise/shims');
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

  it('POSIX 参数含危险字符拒绝启动', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      const result = await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'gnome-terminal', parameters: '--print; rm -rf /' },
        { PATH: '' }
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain('不安全的启动参数');
      expect(mockSpawn).not.toHaveBeenCalled();
      expect(mockWriteFileSync).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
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
      const emitter = new EventEmitter() as EventEmitter & { unref: () => void };
      emitter.unref = () => undefined;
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

  it('合并 env 时 PATH 包含 systemPath + cliBinDir（P0-2 PATH 修复不回归）', async () => {
    const originalPlatform = process.platform;
    const originalPath = process.env.PATH;
    // info 固定系统 PATH，便于精确断言 systemPath 注入
    Object.defineProperty(process, 'platform', { value: 'win32' });
    process.env.PATH = 'C:\\system-bin;C:\\system-bin2';
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' }
      );
      // info spawn 第三个参数 options.env 即 mergedEnv
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      const pathParts = (spawnOptions.env?.PATH ?? '').split(';');
      // info 顺序：mise shims 在前（保证子进程优先找到 cli shim）
      expect(pathParts[0]).toBe('/fake/mise/shims');
      // info 系统 PATH（process.env.PATH）与入参 env.PATH 均被保留
      expect(pathParts).toContain('C:\\system-bin');
      expect(pathParts).toContain('C:\\system-bin2');
      expect(pathParts).toContain('C:\\Windows');
    } finally {
      if (originalPath === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = originalPath;
      }
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });
});
