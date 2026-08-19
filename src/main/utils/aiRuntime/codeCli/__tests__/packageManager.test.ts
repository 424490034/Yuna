// info 编码 CLI 安装/卸载/版本检测测试（mise 托管，mock spawn 与 binaryEnv）

// info Mock 子进程执行（不真实运行 mise）
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

// info Mock binaryEnv（隔离真实文件系统，避免测试创建 ~/.yuan-platform/bin 目录）
jest.mock('../../../binary/binaryEnv', () => ({
  getMiseExecutablePath: jest.fn(() => '/fake/bin/mise.exe'),
  getMiseShimsDir: jest.fn(() => '/fake/mise/shims'),
  getMiseBinDir: jest.fn(() => '/fake/bin'),
  MISE_NODE_VERSION: '24.19.0',
  getBinaryExecutionEnv: jest.fn(() => ({
    MISE_DATA_DIR: '/fake/mise',
    MISE_CONFIG_DIR: '/fake/mise/config',
    MISE_CACHE_DIR: '/fake/mise/cache',
    MISE_STATE_DIR: '/fake/mise/state',
    MISE_SHIMS_DIR: '/fake/mise/shims',
    MISE_YES: '1',
    MISE_NO_ANALYTICS: '1',
    MISE_EXPERIMENTAL: '1',
  })),
  getBinaryIsolatedHomeEnv: jest.fn(() => ({
    HOME: '/fake/mise/home',
    XDG_CONFIG_HOME: '/fake/mise/xdg/config',
    XDG_CACHE_HOME: '/fake/mise/xdg/cache',
    XDG_STATE_HOME: '/fake/mise/xdg/state',
  })),
}));

// info Mock fs.existsSync：默认返回 true（mise 二进制已就绪）
jest.mock('node:fs', () => {
  const actual = jest.requireActual('node:fs');
  return { ...actual, existsSync: jest.fn(() => true) };
});

import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { CodeCli } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { installPackage, uninstallPackage, getInstalledVersion, getLatestVersion, findDependentPackages, prunePackage, invalidateLatestVersionCache } from '../packageManager';

const mockSpawn = spawn as unknown as jest.Mock;

/**
 * 构造假 child 进程：按结果依次触发 stdout/stderr 与 close 事件
 */
function fakeChild(result: { stdout?: string; stderr?: string; code?: number } = {}): EventEmitter {
  const child = new EventEmitter() as EventEmitter & {
    pid: number;
    stdout: EventEmitter;
    stderr: EventEmitter;
  };
  child.pid = 999;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  mockSpawn.mockImplementationOnce(() => {
    if (result.stdout) {
      queueMicrotask(() => child.stdout.emit('data', Buffer.from(result.stdout ?? '')));
    }
    if (result.stderr) {
      queueMicrotask(() => child.stderr.emit('data', Buffer.from(result.stderr ?? '')));
    }
    queueMicrotask(() => child.emit('close', result.code ?? 0));
    return child;
  });
  return child;
}

/** 收集一次执行的全部 spawn 参数（file + args） */
function spawnCallArgs(callIndex = 0): [string, string[]] {
  const call = mockSpawn.mock.calls[callIndex] as [string, string[]];
  return [call[0], call[1]];
}

// info 每个用例前清空 mock 调用与 once 队列，并恢复 existsSync 默认 true
beforeEach(() => {
  jest.clearAllMocks();
  const fsMock = jest.requireMock('node:fs') as { existsSync: jest.Mock };
  fsMock.existsSync.mockReturnValue(true);
  // info 清空模块级最新版本缓存，避免用例间泄漏
  invalidateLatestVersionCache('@anthropic-ai/claude-code');
  invalidateLatestVersionCache('@deepseek-ai/dsh');
});

describe('installPackage', () => {
  it('registry 后端（claude）：mise use -g claude@latest，不带 node runtime + reshim', async () => {
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await installPackage('@anthropic-ai/claude-code', preset);
    expect(result).toEqual({ ok: true });
    expect(mockSpawn).toHaveBeenCalledTimes(2);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['use', '-g', 'claude@latest'],
    ]);
    expect(spawnCallArgs(1)).toEqual(['/fake/bin/mise.exe', ['reshim']]);
  });

  it('npm 后端（gemini）：mise use -g node@24.19.0 npm:<pkg>@latest + reshim', async () => {
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!;
    const result = await installPackage('@google/gemini-cli', preset);
    expect(result).toEqual({ ok: true });
    expect(mockSpawn).toHaveBeenCalledTimes(2);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['use', '-g', 'node@24.19.0', 'npm:@google/gemini-cli@latest'],
    ]);
    expect(spawnCallArgs(1)).toEqual(['/fake/bin/mise.exe', ['reshim']]);
  });

  it('registry 后端支持 name@version 定向安装（版本号从包 spec 尾部提取）', async () => {
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await installPackage('@anthropic-ai/claude-code@2.3.4', preset);
    expect(result).toEqual({ ok: true });
    expect(spawnCallArgs(0)[1]).toContain('claude@2.3.4');
  });

  it('mise 命令非零退出返回 ok:false 与 stderr 摘要', async () => {
    fakeChild({ stderr: 'EPERM: operation not permitted', code: 1 });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await installPackage('@anthropic-ai/claude-code', preset);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('EPERM');
    }
  });

  it('mise 二进制缺失时返回可读错误', async () => {
    // info 重置 existsSync 为 false，模拟 mise 未解包
    const fsMock = jest.requireMock('node:fs') as { existsSync: jest.Mock };
    fsMock.existsSync.mockReturnValue(false);
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await installPackage('@anthropic-ai/claude-code', preset);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('mise');
    }
  });
});

describe('uninstallPackage', () => {
  it('registry 后端：mise unuse -g claude + uninstall --all claude + reshim', async () => {
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await uninstallPackage('@anthropic-ai/claude-code', preset);
    expect(result).toEqual({ ok: true });
    expect(mockSpawn).toHaveBeenCalledTimes(3);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['unuse', '-g', 'claude'],
    ]);
    expect(spawnCallArgs(1)).toEqual([
      '/fake/bin/mise.exe',
      ['uninstall', '--all', 'claude'],
    ]);
    expect(spawnCallArgs(2)).toEqual(['/fake/bin/mise.exe', ['reshim']]);
  });
});

describe('getInstalledVersion', () => {
  it('解析 mise ls --json 的 active entry 版本（registry 后端按可执行名查询）', async () => {
    fakeChild({
      stdout: JSON.stringify({ claude: [{ version: '2.0.1', active: true }] }),
    });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const version = await getInstalledVersion(preset);
    expect(version).toBe('2.0.1');
    expect(spawnCallArgs(0)).toEqual(['/fake/bin/mise.exe', ['ls', '--json', 'claude']]);
  });

  it('npm 后端按 miseTool（npm:<pkg>）查询', async () => {
    fakeChild({
      stdout: JSON.stringify({ 'npm:@google/gemini-cli': [{ version: '1.2.3', active: true }] }),
    });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!;
    expect(await getInstalledVersion(preset)).toBe('1.2.3');
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['ls', '--json', 'npm:@google/gemini-cli'],
    ]);
  });

  it('无 active entry 时取唯一 entry 版本', async () => {
    fakeChild({
      stdout: JSON.stringify({ claude: [{ version: '2.0.1' }] }),
    });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    expect(await getInstalledVersion(preset)).toBe('2.0.1');
  });

  it('命令失败返回 null', async () => {
    fakeChild({ stderr: 'tool not found', code: 1 });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    expect(await getInstalledVersion(preset)).toBeNull();
  });

  it('JSON 解析异常返回 null', async () => {
    fakeChild({ stdout: 'not-json' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    expect(await getInstalledVersion(preset)).toBeNull();
  });
});

describe('getLatestVersion', () => {
  it('npm 后端执行 mise latest npm:<pkg> 获取最新版本', async () => {
    fakeChild({ stdout: '2.5.0\n' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!;
    expect(await getLatestVersion('@google/gemini-cli', preset)).toBe('2.5.0');
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['latest', 'npm:@google/gemini-cli'],
    ]);
  });

  it('registry 后端按可执行名查询最新版本', async () => {
    fakeChild({ stdout: '2.5.0\n' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    expect(await getLatestVersion('@anthropic-ai/claude-code', preset)).toBe('2.5.0');
    expect(spawnCallArgs(0)).toEqual(['/fake/bin/mise.exe', ['latest', 'claude']]);
  });
});

describe('getLatestVersion 缓存', () => {
  it('TTL 内重复查询命中缓存，不再执行 mise latest', async () => {
    const claudePreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const second = await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    expect(second).toBe('2.5.0');
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it('invalidate 后重新查询 registry', async () => {
    const claudePreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    invalidateLatestVersionCache('@anthropic-ai/claude-code');
    fakeChild({ stdout: '2.6.0\n' });
    expect(await getLatestVersion('@anthropic-ai/claude-code', claudePreset)).toBe('2.6.0');
    expect(mockSpawn).toHaveBeenCalledTimes(2);
  });

  it('缓存过期后重新查询 registry', async () => {
    const claudePreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_000);
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    // info 推进超过 TTL（10min）后再次查询应重新执行 mise latest
    nowSpy.mockReturnValue(1_000 + 10 * 60 * 1000 + 1);
    fakeChild({ stdout: '2.7.0\n' });
    expect(await getLatestVersion('@anthropic-ai/claude-code', claudePreset)).toBe('2.7.0');
    expect(mockSpawn).toHaveBeenCalledTimes(2);
    nowSpy.mockRestore();
  });

  it('查询失败不缓存 null（下次调用重试）', async () => {
    const claudePreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    fakeChild({ stderr: 'network error', code: 1 });
    expect(await getLatestVersion('@anthropic-ai/claude-code', claudePreset)).toBeNull();
    fakeChild({ stdout: '2.8.0\n' });
    expect(await getLatestVersion('@anthropic-ai/claude-code', claudePreset)).toBe('2.8.0');
    expect(mockSpawn).toHaveBeenCalledTimes(2);
  });

  it('预发布与正式版本线分别缓存（DSH 预发布查询不污染正式线）', async () => {
    const dshPreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.DEEPSEEK_HARNESS]!;
    fakeChild({ stdout: '1.0.0-rc.1\n' });
    await getLatestVersion('@deepseek-ai/dsh', dshPreset);
    // info 预发布线缓存命中，不再触发查询
    await getLatestVersion('@deepseek-ai/dsh', dshPreset);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });
});

describe('findDependentPackages', () => {
  it('后端可读且无依赖模型时返回空数组（不牵连平级工具）', async () => {
    // info 多个独立 npm 包共存：平级工具互不依赖，预检通过
    fakeChild({
      stdout: JSON.stringify({
        'npm:@anthropic-ai/claude-code': [{ version: '2.0.1', active: true }],
        'npm:@openai/codex': [{ version: '1.0.0', active: true }],
        'node@24.19.0': [{ version: '24.19.0', active: true }],
      }),
    });
    const dependents = await findDependentPackages('@anthropic-ai/claude-code');
    expect(dependents).toEqual([]);
    expect(spawnCallArgs(0)).toEqual(['/fake/bin/mise.exe', ['ls', '--installed', '--json']]);
  });

  it('命令失败时抛错（fail-closed：后端不可读拒绝卸载）', async () => {
    fakeChild({ stderr: 'mise is broken', code: 1 });
    await expect(findDependentPackages('@anthropic-ai/claude-code')).rejects.toThrow('mise is broken');
  });

  it('JSON 解析失败时抛错', async () => {
    fakeChild({ stdout: 'not-json' });
    await expect(findDependentPackages('@anthropic-ai/claude-code')).rejects.toThrow('无效的已安装工具状态');
  });

  it('顶层结构非对象时抛错', async () => {
    fakeChild({ stdout: '[1,2]' });
    await expect(findDependentPackages('@anthropic-ai/claude-code')).rejects.toThrow('无效的已安装工具状态');
  });

  it('条目不合法（非数组）时抛错', async () => {
    fakeChild({
      stdout: JSON.stringify({ 'node@24.19.0': 'broken-entry' }),
    });
    await expect(findDependentPackages('@anthropic-ai/claude-code')).rejects.toThrow('无效的已安装工具状态');
  });

  it('空安装状态视为可读，返回空数组', async () => {
    fakeChild({ stdout: '{}' });
    expect(await findDependentPackages('@anthropic-ai/claude-code')).toEqual([]);
  });
});

describe('prunePackage', () => {
  it('registry 后端执行 mise prune <可执行名> 清理废弃版本', async () => {
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    await prunePackage('@anthropic-ai/claude-code', preset);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['prune', 'claude'],
    ]);
  });

  it('npm 后端执行 mise prune npm:<pkg> 清理废弃版本', async () => {
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!;
    await prunePackage('@google/gemini-cli', preset);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['prune', 'npm:@google/gemini-cli'],
    ]);
  });
});