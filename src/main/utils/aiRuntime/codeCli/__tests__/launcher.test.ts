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

// info 部分mock node:os：仅覆盖 tmpdir，保留 homedir 等真实 API（logger 链上的 folderAssets 依赖 homedir）
jest.mock('node:os', () => {
  const actual = jest.requireActual('node:os');
  return {
    ...actual,
    tmpdir: () => '/fake/tmp',
  };
});

jest.mock('../../../binary/binaryEnv', () => ({
  getMiseShimsDir: () => '/fake/mise/shims',
  getMiseBinDir: () => '/fake/mise/bin',
  getBinaryExecutionEnv: () => ({
    MISE_DATA_DIR: '/fake/mise/data',
    MISE_CONFIG_DIR: '/fake/mise/config',
    MISE_CACHE_DIR: '/fake/mise/cache',
    MISE_STATE_DIR: '/fake/mise/state',
    MISE_SHIMS_DIR: '/fake/mise/shims',
    MISE_YES: '1',
    MISE_NO_ANALYTICS: '1',
    MISE_EXPERIMENTAL: '1',
  }),
  getMinGitCmdDirIfExists: () => '/fake/mingit/cmd',
  dedupePathSegments: (p: string) => p,
}));

// info mock 登录 shell 环境来源（launcher 延迟 require mcp/transport，避免 jest 环境缺 MessagePort 连锁加载失败）
jest.mock('../../../shellEnv', () => ({
  getShellEnv: jest.fn(),
}));

import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync, chmodSync } from 'node:fs';
import { getShellEnv } from '../../../shellEnv';
import { launchTool } from '../launcher';

const mockSpawn = spawn as unknown as jest.Mock;
const mockWriteFileSync = writeFileSync as unknown as jest.Mock;
const mockGetShellEnv = getShellEnv as unknown as jest.Mock;

describe('launchTool', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认登录 shell 环境：含用户 PATH 与 ambient MISE_*（验证托管剥离/系统保留）
    mockGetShellEnv.mockResolvedValue({
      PATH: 'C:\\shell-bin;C:\\shell-bin2',
      MISE_FOO: 'ambient-foo',
    });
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
    // info 默认提供 LOCALAPPDATA，使 win32 裸终端走 wt.exe 借道分支（真实控制台提供 TTY）
    process.env.LOCALAPPDATA = '/fake/localappdata';
  });

  it('win32 生成 bat：chcp 65001 + PATH 注入 mise shims + 0600，借道 wt.exe 拉起 cmd', async () => {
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
    // info CMD 借道 wt.exe 提供真实 TTY（此前直接 spawn cmd.exe 无 TTY，交互 CLI 会退出）
    const wtPath = join('/fake/localappdata', 'Microsoft', 'WindowsApps', 'wt.exe');
    expect(mockSpawn.mock.calls[0][0]).toBe(wtPath);
    expect(mockSpawn.mock.calls[0][1]).toEqual(['-d', 'D:\\work', 'cmd.exe', '/k', batPath]);
  });

  it('win32 PowerShell 借道 wt.exe 以 -Command 内联调用 bat（-File 无法执行 .bat）', async () => {
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'PowerShell' },
      { PATH: 'C:\\Windows' }
    );
    expect(result.success).toBe(true);
    const wtPath = join('/fake/localappdata', 'Microsoft', 'WindowsApps', 'wt.exe');
    expect(mockSpawn.mock.calls[0][0]).toBe(wtPath);
    const [batPath] = mockWriteFileSync.mock.calls[0];
    const args = mockSpawn.mock.calls[0][1] as string[];
    expect(args).toEqual([
      '-d',
      'D:\\work',
      'powershell.exe',
      '-NoExit',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `& '${batPath}'`,
    ]);
  });

  it('win32 无 LOCALAPPDATA（wt 不可用）时回退直接 spawn cmd.exe', async () => {
    delete process.env.LOCALAPPDATA;
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
      { PATH: 'C:\\Windows' }
    );
    expect(result.success).toBe(true);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(mockSpawn.mock.calls[0][0]).toBe('cmd.exe');
    expect(mockSpawn.mock.calls[0][1]).toContain('/k');
  });

  it('win32 wt.exe spawn 失败时回退直接 spawn cmd.exe', async () => {
    const wtPath = join('/fake/localappdata', 'Microsoft', 'WindowsApps', 'wt.exe');
    mockSpawn.mockImplementation((cmd: string) => {
      const emitter = new EventEmitter() as EventEmitter & { unref: () => void };
      emitter.unref = () => undefined;
      // info 仅 wt 路径 spawn 失败，回退路径正常 emit spawn
      if (cmd === wtPath) {
        process.nextTick(() => emitter.emit('error', new Error('ENOENT')));
      } else {
        process.nextTick(() => emitter.emit('spawn'));
      }
      return emitter;
    });
    const result = await launchTool(
      { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
      { PATH: 'C:\\Windows' }
    );
    expect(result.success).toBe(true);
    expect(mockSpawn).toHaveBeenCalledTimes(2);
    expect(mockSpawn.mock.calls[0][0]).toBe(wtPath);
    expect(mockSpawn.mock.calls[1][0]).toBe('cmd.exe');
  });

  it('antigravity 附带 --gemini_dir 与 --model 参数（win32 bat）', async () => {
    await launchTool(
      {
        toolId: 'antigravity-cli',
        executable: 'agy',
        directory: 'D:\\work',
        terminal: 'CMD',
        modelId: 'gemini-2.5-pro',
        geminiDir: 'C:\\Users\\me\\AppData\\Antigravity',
      },
      { PATH: '' }
    );
    const content = String(mockWriteFileSync.mock.calls[0][1]);
    expect(content).toContain('--gemini_dir=C:\\Users\\me\\AppData\\Antigravity');
    expect(content).toContain('--model gemini-2.5-pro');
  });

  it('darwin antigravity 内联脚本附带 --model 参数', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      const result = await launchTool(
        { toolId: 'antigravity-cli', executable: 'agy', directory: '/work', terminal: 'kitty', modelId: 'gemini-2.5-pro' },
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

  it('linux antigravity 内联脚本附带 --model 参数', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      const result = await launchTool(
        { toolId: 'antigravity-cli', executable: 'agy', directory: '/work', terminal: 'gnome-terminal', modelId: 'gemini-2.5-pro' },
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

  it('darwin 非 antigravity 工具不追加 --model', async () => {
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
      { toolId: 'antigravity-cli', executable: 'agy', directory: 'D:\\work', terminal: 'CMD', modelId: 'x; rm -rf' },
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

  it('win32 参数含危险字符拒绝启动（与 POSIX 统一白名单）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const result = await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD', parameters: '--print; calc' },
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

  it('win32 快捷指令 --auto 拼入 bat（统一白名单放行）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const result = await launchTool(
        { toolId: 'opencode', executable: 'opencode', directory: 'D:\\work', terminal: 'CMD', parameters: '--auto' },
        { PATH: '' }
      );
      expect(result.success).toBe(true);
      const content = String(mockWriteFileSync.mock.calls[0][1]);
      expect(content).toContain('call "opencode.exe" --auto');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('POSIX 快捷指令 --auto 拼入终端脚本', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      const result = await launchTool(
        { toolId: 'opencode', executable: 'opencode', directory: '/work', terminal: 'gnome-terminal', parameters: '--auto' },
        { PATH: '' }
      );
      expect(result.success).toBe(true);
      const args = mockSpawn.mock.calls[0][1] as string[];
      expect(args.join(' ')).toContain("'opencode' --auto");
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

  it('合并 env 时 PATH 包含登录 shell PATH + env.PATH + shims 前置（P0-2 PATH 修复不回归）', async () => {
    const originalPlatform = process.platform;
    // info 固定 win32，便于精确断言分隔符与 PATH 顺序
    Object.defineProperty(process, 'platform', { value: 'win32' });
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
      // info 顺序：mise shims 在前（保证子进程优先找到托管 cli shim）
      expect(pathParts[0]).toBe('/fake/mise/shims');
      // info 登录 shell PATH（getShellEnv 返回）与入参 env.PATH 均被保留
      expect(pathParts).toContain('C:\\shell-bin');
      expect(pathParts).toContain('C:\\shell-bin2');
      expect(pathParts).toContain('C:\\Windows');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('托管安装注入隔离 MISE_* 并剥离用户 ambient MISE_*（win32 bat + spawn env）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    // info 模拟用户 shell 携带 ambient MISE_*（含同名 MISE_DATA_DIR 干扰值）
    mockGetShellEnv.mockResolvedValue({
      PATH: 'C:\\shell-bin',
      MISE_FOO: 'ambient-foo',
      MISE_DATA_DIR: 'user-mise-data',
    });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        {}
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      // info 隔离 MISE_* 已注入（覆盖 ambient 同名变量）
      expect(spawnOptions.env).toEqual(
        expect.objectContaining({
          MISE_DATA_DIR: '/fake/mise/data',
          MISE_SHIMS_DIR: '/fake/mise/shims',
          MISE_YES: '1',
          MISE_NO_ANALYTICS: '1',
        }),
      );
      // info 其余 ambient MISE_* 被剥离，不泄漏进启动环境
      expect(spawnOptions.env?.MISE_FOO).toBeUndefined();
      // info bat 内 env 前缀同步注入（终端内 set 覆盖）
      const batContent = String(mockWriteFileSync.mock.calls[0][1]);
      expect(batContent).toContain('set "MISE_DATA_DIR=/fake/mise/data"');
      expect(batContent).not.toContain('user-mise-data');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('系统安装不注入 MISE_*、不前置 shims、保留用户 ambient 环境', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    mockGetShellEnv.mockResolvedValue({
      PATH: 'C:\\shell-bin',
      MISE_DATA_DIR: 'user-mise-data',
    });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' },
        { isSystemInstall: true }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      // info 不注入隔离 MISE_*：用户 shell 的 mise 环境保留（系统 CLI 依赖用户自己的 mise shim）
      expect(spawnOptions.env?.MISE_DATA_DIR).toBe('user-mise-data');
      expect(spawnOptions.env?.MISE_SHIMS_DIR).toBeUndefined();
      // info 不前置 mise shims：PATH 以登录 shell PATH 开头，env.PATH 仍保留
      const pathParts = (spawnOptions.env?.PATH ?? '').split(';');
      expect(pathParts[0]).not.toBe('/fake/mise/shims');
      expect(pathParts[0]).toBe('C:\\shell-bin');
      expect(pathParts).toContain('C:\\Windows');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('win32 系统安装绝对路径（.cmd shim）原样使用，不强制补 .exe', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const cmdPath = 'C:\\Users\\me\\AppData\\Roaming\\npm\\opencode.cmd';
      await launchTool(
        { toolId: 'opencode', executable: cmdPath, directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' },
        { isSystemInstall: true }
      );
      const content = String(mockWriteFileSync.mock.calls[0][1]);
      // info cmd 对带显式扩展名的命令不做 PATHEXT 回退，路径必须原样保留（npm 全局 shim 为 .cmd）
      expect(content).toContain(`call "${cmdPath}"`);
      expect(content).not.toContain('opencode.cmd.exe');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('win32 裸名仍强制补 .exe（托管 mise shim 形态不回归）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' }
      );
      const content = String(mockWriteFileSync.mock.calls[0][1]);
      expect(content).toContain('call "claude.exe"');
      expect(content).not.toContain('claude.exe.exe');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('POSIX 托管安装终端脚本先 unset ambient MISE_* 再 export 注入值（clearAmbientMise）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'gnome-terminal' },
        {}
      );
      const args = mockSpawn.mock.calls[0][1] as string[];
      const script = args[args.length - 1] as string;
      // info clearAmbientMise 片段：终端 shell 重新导出 ambient MISE_* 前被 unset
      expect(script).toContain('for _yuan_mise_key in $(env | sed -n');
      expect(script).toContain('unset "$_yuan_mise_key"');
      // info 注入的隔离 MISE_* 仍被 export（clearAmbientMise 不影响注入值）
      expect(script).toContain("export MISE_DATA_DIR='/fake/mise/data'");
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('POSIX 系统安装终端脚本不注入 clearAmbientMise 片段', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'gnome-terminal' },
        {},
        { isSystemInstall: true }
      );
      const args = mockSpawn.mock.calls[0][1] as string[];
      const script = args[args.length - 1] as string;
      expect(script).not.toContain('unset');
      expect(script).not.toContain("export MISE_DATA_DIR");
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('P1：Windows 登录 shell 环境 PATH 键名为小写 Path 时系统安装仍正确合并（大小写不敏感）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    // info 真实 Windows 下 getProcessEnvCopy 保留原始键名，可能为 'Path'；若按全大写 PATH 访问会取到 undefined
    mockGetShellEnv.mockResolvedValue({
      Path: 'C:\\shell-bin',
      MISE_DATA_DIR: 'user-mise-data',
    });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' },
        { isSystemInstall: true }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      // info 系统分支 PATH = 登录 shell Path + env.PATH，不得为空也不得丢失用户 PATH
      const pathParts = (spawnOptions.env?.PATH ?? '').split(';');
      expect(pathParts).toContain('C:\\shell-bin');
      expect(pathParts).toContain('C:\\Windows');
      expect(pathParts[0]).toBe('C:\\shell-bin');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('P1：Windows 登录 shell 环境 PATH 键名为小写 Path 时托管安装保留用户 PATH 并前置 shims', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    mockGetShellEnv.mockResolvedValue({
      Path: 'C:\\shell-bin',
      MISE_FOO: 'ambient-foo',
    });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      const pathParts = (spawnOptions.env?.PATH ?? '').split(';');
      // info 托管分支 PATH = mise shims + 登录 shell Path + env.PATH
      expect(pathParts[0]).toBe('/fake/mise/shims');
      expect(pathParts).toContain('C:\\shell-bin');
      expect(pathParts).toContain('C:\\Windows');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('win32 托管安装将 MinGit cmd 目录追加到 PATH 尾部（last-resort git）', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      const pathParts = (spawnOptions.env?.PATH ?? '').split(';');
      // info MinGit 位于尾部：shims 前置 + 用户 PATH 均在其之前
      expect(pathParts[pathParts.length - 1]).toBe('/fake/mingit/cmd');
      expect(pathParts[0]).toBe('/fake/mise/shims');
      expect(pathParts).toContain('C:\\Windows');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('win32 系统安装同样追加 MinGit cmd 目录到 PATH 尾部', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    mockGetShellEnv.mockResolvedValue({
      PATH: 'C:\\shell-bin',
      MISE_DATA_DIR: 'user-mise-data',
    });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' },
        { isSystemInstall: true }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      const pathParts = (spawnOptions.env?.PATH ?? '').split(';');
      expect(pathParts[pathParts.length - 1]).toBe('/fake/mingit/cmd');
      expect(pathParts[0]).toBe('C:\\shell-bin');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('POSIX 平台不追加 MinGit cmd 目录到 PATH 尾部', async () => {
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: '/work', terminal: 'gnome-terminal' },
        { PATH: '' }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      expect(spawnOptions.env?.PATH).not.toContain('/fake/mingit/cmd');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  it('运行时 env 剔除 MISE_URL_REPLACEMENTS（避免 bat set 转义后 mise shim panic）', async () => {
    const originalPlatform = process.platform;
    const originalValue = process.env.MISE_URL_REPLACEMENTS;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    process.env.MISE_URL_REPLACEMENTS =
      '{"https://github.com":"https://ghfast.top/https://github.com"}';
    try {
      await launchTool(
        { toolId: 'claude-code', executable: 'claude', directory: 'D:\\work', terminal: 'CMD' },
        { PATH: 'C:\\Windows' }
      );
      const spawnOptions = mockSpawn.mock.calls[0][2] as {
        env?: Record<string, string>;
      };
      // info 关键：该变量不得进入运行时 bat 环境（实测其 JSON 值经 set 转义后致 mise panic exit 101）
      expect(spawnOptions.env).not.toHaveProperty('MISE_URL_REPLACEMENTS');
    } finally {
      if (originalValue === undefined) {
        delete process.env.MISE_URL_REPLACEMENTS;
      } else {
        process.env.MISE_URL_REPLACEMENTS = originalValue;
      }
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });
});
