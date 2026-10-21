// info 编码 CLI 安装/卸载/版本检测测试（mise 托管，mock spawn 与 binaryEnv）

// info Mock 子进程执行（不真实运行 mise / tar）
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
  spawnSync: jest.fn(() => ({ status: 0, stdout: '', stderr: '' })),
}));

// info Mock node:https（npmNativeBinary 补装链路的 registry 元数据与 tarball 下载，不真实联网）
jest.mock('node:https', () => ({
  get: jest.fn(),
}));

// info Mock binaryEnv（隔离真实文件系统，避免测试创建 ~/.yuan-platform/bin 目录）
// info dedupePathSegments 为纯字符串逻辑（非 FS 依赖），保留真实实现以免 PATH 断言失真
jest.mock('../../../binary/binaryEnv', () => ({
  getMiseExecutablePath: jest.fn(() => '/fake/bin/mise.exe'),
  getMiseShimsDir: jest.fn(() => '/fake/mise/shims'),
  getMiseBinDir: jest.fn(() => '/fake/bin'),
  getMiseInstallsDir: jest.fn(() => '/fake/mise/installs'),
  getMiseNodeExecutablePath: jest.fn(() => '/fake/mise/installs/node/24.19.0/node.exe'),
  getMiseNodeBinDir: jest.fn(() => '/fake/mise/installs/node/24.19.0'),
  MISE_NODE_VERSION: '24.19.0',
  // info Windows shim 宿主兜底（幂等拷贝），测试环境无真实文件系统，直接空实现
  ensureMiseShimHost: jest.fn(),
  dedupePathSegments: jest.requireActual('../../../binary/binaryEnv').dedupePathSegments,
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

// info Mock AIControlModel（下载源设置在 AIControl.feature.binary.install_settings）
jest.mock('../../../nodeServer/store/ai/control', () => ({
  AIControlModel: {
    query: jest.fn(() => ({})),
  },
}));

// info Mock 区域判定（默认非中国区，用例内按需切换）
jest.mock('../../inference/regionUtils', () => ({
  isInChina: jest.fn(() => false),
}));

// info Mock fs：existsSync 默认 true；补装链路的 copyFileSync/statSync 打桩（无需真实文件）
jest.mock('node:fs', () => {
  const actual = jest.requireActual('node:fs');
  return {
    ...actual,
    existsSync: jest.fn(() => true),
    copyFileSync: jest.fn(),
    statSync: jest.fn(() => ({ size: 5 * 1024 * 1024 })),
  };
});

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { get as httpsGet } from 'node:https';
import { CodeCli } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { BINARY_INSTALL_PREFERENCE_KEY } from '../../../../../shared/data/presets/binaryTools';
import { AIControlModel } from '../../../nodeServer/store/ai/control';
import { isInChina } from '../../inference/regionUtils';
import { installPackage, uninstallPackage, getInstalledVersion, getLatestVersion, findDependentPackages, prunePackage, invalidateLatestVersionCache } from '../packageManager';

const mockSpawn = spawn as unknown as jest.Mock;
const mockHttpsGet = httpsGet as unknown as jest.Mock;
const mockAIControlQuery = AIControlModel.query as jest.Mock;
const mockIsInChina = isInChina as jest.Mock;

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

/** 收集一次执行的 spawn 环境变量（第三个参数 options.env） */
function spawnCallEnv(callIndex = 0): Record<string, string | undefined> {
  const call = mockSpawn.mock.calls[callIndex] as [string, string[], { env?: Record<string, string | undefined> }];
  return call[2]?.env ?? {};
}

/** 设置 AIControl 中的下载源设置（覆盖/清空默认） */
function mockInstallSettings(settings?: Record<string, unknown>): void {
  mockAIControlQuery.mockReturnValue(
    settings === undefined ? {} : { [BINARY_INSTALL_PREFERENCE_KEY]: settings },
  );
}

// info 每个用例前清空 mock 调用与 once 队列，并恢复 existsSync 默认 true
beforeEach(() => {
  jest.clearAllMocks();
  const fsMock = jest.requireMock('node:fs') as { existsSync: jest.Mock };
  fsMock.existsSync.mockReturnValue(true);
  // info 下载源默认：无用户设置、非中国区
  mockInstallSettings();
  mockIsInChina.mockReturnValue(false);
  // info 清空模块级最新版本缓存，避免用例间泄漏
  invalidateLatestVersionCache('@anthropic-ai/claude-code');
  invalidateLatestVersionCache('@deepseek-ai/dsh');
});

describe('installPackage', () => {
  /** 构造 https.get 请求桩：返回请求 EventEmitter（仅监听 error），res 为 PassThrough 可写回数据 */
  function fakeHttpsResponse(handler: (res: PassThrough) => void): void {
    mockHttpsGet.mockImplementationOnce(
      (url: string, cb: (res: PassThrough) => void) => {
        const res = new PassThrough();
        // info 模拟 http.IncomingMessage（PassThrough 无 statusCode 字段，断言收窄赋值）
        (res as PassThrough & { statusCode: number }).statusCode = 200;
        queueMicrotask(() => {
          cb(res);
          handler(res);
        });
        return new EventEmitter();
      },
    );
  }

  // info 辅助：构造 registry 元数据响应（claude 独立平台包形态，optionalDependencies 为纯版本号）
  function fakeRegistryMeta(): void {
    fakeHttpsResponse((res) => {
      res.end(
        JSON.stringify({
          versions: {
            '2.3.4': {
              optionalDependencies: {
                '@anthropic-ai/claude-code-win32-x64': '2.3.4',
              },
            },
          },
        }),
      );
    });
  }

  // info 辅助：构造 tarball 下载响应（body 为伪二进制，触发 file finish 完成下载）
  function fakeTarball(): void {
    fakeHttpsResponse((res) => {
      res.end(Buffer.from('x'.repeat(1024 * 1024 + 100)));
    });
  }

  it('npm 后端（claude）：mise use -g node@<ver> npm:<pkg>@latest + reshim + 补装原生二进制', async () => {
    fakeChild({ stdout: '' }); // use
    fakeChild({ stdout: '' }); // reshim
    // info mise ls 查询安装版本（补装前置）
    fakeChild({
      stdout: JSON.stringify({
        'npm:@anthropic-ai/claude-code': [{ version: '2.3.4', active: true }],
      }),
    });
    fakeRegistryMeta();
    fakeTarball();
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await installPackage('@anthropic-ai/claude-code', preset);
    expect(result).toEqual({ ok: true });
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['use', '-g', 'node@24.19.0', 'npm:@anthropic-ai/claude-code@latest'],
    ]);
    expect(spawnCallArgs(1)).toEqual(['/fake/bin/mise.exe', ['reshim']]);
    expect(mockSpawn).toHaveBeenCalledTimes(3);
  });

  it('npm 后端（qwen）：mise use -g node@24.19.0 npm:<pkg>@latest + reshim', async () => {
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!;
    const result = await installPackage('@qwen-code/qwen-code', preset);
    expect(result).toEqual({ ok: true });
    expect(mockSpawn).toHaveBeenCalledTimes(2);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['use', '-g', 'node@24.19.0', 'npm:@qwen-code/qwen-code@latest'],
    ]);
    expect(spawnCallArgs(1)).toEqual(['/fake/bin/mise.exe', ['reshim']]);
  });

  it('npm 后端支持 name@version 定向安装（无版本号显式 @latest）', async () => {
    fakeChild({ stdout: '' }); // use
    fakeChild({ stdout: '' }); // reshim
    fakeChild({
      stdout: JSON.stringify({
        'npm:@anthropic-ai/claude-code': [{ version: '2.3.4', active: true }],
      }),
    }); // ls
    fakeRegistryMeta();
    fakeTarball();
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await installPackage('@anthropic-ai/claude-code@2.3.4', preset);
    expect(result).toEqual({ ok: true });
    expect(spawnCallArgs(0)[1]).toContain('npm:@anthropic-ai/claude-code@2.3.4');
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
  it('npm 后端（claude）：mise unuse -g npm:<pkg> + uninstall --all + reshim', async () => {
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const result = await uninstallPackage('@anthropic-ai/claude-code', preset);
    expect(result).toEqual({ ok: true });
    expect(mockSpawn).toHaveBeenCalledTimes(3);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['unuse', '-g', 'npm:@anthropic-ai/claude-code'],
    ]);
    expect(spawnCallArgs(1)).toEqual([
      '/fake/bin/mise.exe',
      ['uninstall', '--all', 'npm:@anthropic-ai/claude-code'],
    ]);
    expect(spawnCallArgs(2)).toEqual(['/fake/bin/mise.exe', ['reshim']]);
  });
});

describe('getInstalledVersion', () => {
  it('npm 后端（claude）按 miseTool（npm:<pkg>）查询 active entry 版本', async () => {
    fakeChild({
      stdout: JSON.stringify({ 'npm:@anthropic-ai/claude-code': [{ version: '2.0.1', active: true }] }),
    });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    const version = await getInstalledVersion(preset);
    expect(version).toBe('2.0.1');
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['ls', '--json', 'npm:@anthropic-ai/claude-code'],
    ]);
  });

  it('npm 后端按 miseTool（npm:<pkg>）查询', async () => {
    fakeChild({
      stdout: JSON.stringify({ 'npm:@qwen-code/qwen-code': [{ version: '1.2.3', active: true }] }),
    });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!;
    expect(await getInstalledVersion(preset)).toBe('1.2.3');
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['ls', '--json', 'npm:@qwen-code/qwen-code'],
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
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!;
    expect(await getLatestVersion('@qwen-code/qwen-code', preset)).toBe('2.5.0');
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['latest', 'npm:@qwen-code/qwen-code'],
    ]);
  });

  it('npm 后端（claude）按 npm:<pkg> 查询最新版本', async () => {
    fakeChild({ stdout: '2.5.0\n' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    expect(await getLatestVersion('@anthropic-ai/claude-code', preset)).toBe('2.5.0');
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['latest', 'npm:@anthropic-ai/claude-code'],
    ]);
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
  it('后端可读且平级工具互不依赖时返回空数组', async () => {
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

  // info 依赖模型统一后（npm 后端依赖 node），卸载 node 应牵连全部已安装 npm 工具
  it('卸载 node 时牵连全部已安装 npm 工具', async () => {
    fakeChild({
      stdout: JSON.stringify({
        'npm:@anthropic-ai/claude-code': [{ version: '2.0.1', active: true }],
        'npm:@openai/codex': [{ version: '1.0.0', active: true }],
        'node@24.19.0': [{ version: '24.19.0', active: true }],
      }),
    });
    const dependents = await findDependentPackages('node');
    expect(dependents).toEqual(['@anthropic-ai/claude-code', '@openai/codex']);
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
  it('npm 后端（claude）执行 mise prune npm:<pkg> 清理废弃版本', async () => {
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;
    await prunePackage('@anthropic-ai/claude-code', preset);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['prune', 'npm:@anthropic-ai/claude-code'],
    ]);
  });

  it('npm 后端执行 mise prune npm:<pkg> 清理废弃版本', async () => {
    fakeChild({ stdout: '' });
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!;
    await prunePackage('@qwen-code/qwen-code', preset);
    expect(spawnCallArgs(0)).toEqual([
      '/fake/bin/mise.exe',
      ['prune', 'npm:@qwen-code/qwen-code'],
    ]);
  });
});

describe('buildMiseEnv 下载源注入', () => {
  const claudePreset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!;

  // info 白名单会透传 ambient registry 环境变量（机器/user 级 npm 配置可能已注入，
  // info 如 NPM_CONFIG_REGISTRY=npmmirror）；用例期望"干净环境"基线，故在每个用例前屏蔽并恢复
  const REGISTRY_ENV_KEYS = ['NPM_CONFIG_REGISTRY', 'npm_config_registry', 'PIP_INDEX_URL'];
  let ambientRegistryEnv: Record<string, string | undefined> = {};
  beforeEach(() => {
    ambientRegistryEnv = {};
    for (const key of REGISTRY_ENV_KEYS) {
      ambientRegistryEnv[key] = process.env[key];
      delete process.env[key];
    }
  });
  afterEach(() => {
    for (const key of REGISTRY_ENV_KEYS) {
      if (ambientRegistryEnv[key] === undefined) delete process.env[key];
      else process.env[key] = ambientRegistryEnv[key]!;
    }
  });

  /** 临时覆盖主进程环境变量，返回恢复函数（保证用例间不泄漏） */
  function setProcessEnv(key: string, value: string | undefined): () => void {
    const prev = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    return () => {
      if (prev === undefined) delete process.env[key];
      else process.env[key] = prev;
    };
  }

  it('默认（无设置、非中国区）：npm/pip 镜像不注入，签名校验默认关闭', async () => {
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.NPM_CONFIG_REGISTRY).toBeUndefined();
    expect(env.PIP_INDEX_URL).toBeUndefined();
    expect(env.MISE_URL_REPLACEMENTS).toBeUndefined();
    // verifySignatures 默认 false → 注入 aqua 禁用标记
    expect(env.MISE_AQUA_COSIGN).toBe('false');
    expect(env.MISE_AQUA_SLSA).toBe('false');
    expect(env.MISE_AQUA_MINISIGN).toBe('false');
    expect(env.MISE_AQUA_GITHUB_ATTESTATIONS).toBe('false');
  });

  it('用户显式 npmRegistry 覆盖 ambient 与中国区兜底（pip 兜底仍生效）', async () => {
    mockInstallSettings({ npmRegistry: 'https://registry.example.com' });
    const restore = setProcessEnv('NPM_CONFIG_REGISTRY', 'https://ambient.example.com');
    mockIsInChina.mockReturnValue(true);
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.NPM_CONFIG_REGISTRY).toBe('https://registry.example.com');
    expect(env.npm_config_registry).toBe('https://registry.example.com');
    // pip 未显式配置 → 中国区兜底清华源
    expect(env.PIP_INDEX_URL).toBe('https://pypi.tuna.tsinghua.edu.cn/simple');
    restore();
  });

  it('githubMirror 生成 MISE_URL_REPLACEMENTS 前缀替换（API 仍直连）', async () => {
    mockInstallSettings({ githubMirror: 'https://ghfast.top' });
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    expect(spawnCallEnv(0).MISE_URL_REPLACEMENTS).toBe(
      JSON.stringify({ 'https://github.com': 'https://ghfast.top/https://github.com' }),
    );
  });

  it('githubToken 仅显式配置注入；ambient GITHUB_TOKEN/GH_TOKEN/NPM_TOKEN 不透传', async () => {
    mockInstallSettings({ githubToken: 'ghp_explicit' });
    const restoreToken = setProcessEnv('GITHUB_TOKEN', 'ambient-secret');
    const restoreGh = setProcessEnv('GH_TOKEN', 'ambient-gh');
    const restoreNpm = setProcessEnv('NPM_TOKEN', 'ambient-npm');
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.GITHUB_TOKEN).toBe('ghp_explicit');
    expect(env.GH_TOKEN).toBeUndefined();
    expect(env.NPM_TOKEN).toBeUndefined();
    restoreToken(); restoreGh(); restoreNpm();
  });

  it('pipIndexUrl 注入 PIP_INDEX_URL 并派生 pipx registry URL（{}/ 后缀）', async () => {
    mockInstallSettings({ pipIndexUrl: 'https://pypi.tuna.tsinghua.edu.cn/simple' });
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.PIP_INDEX_URL).toBe('https://pypi.tuna.tsinghua.edu.cn/simple');
    expect(env.MISE_PIPX_REGISTRY_URL).toBe('https://pypi.tuna.tsinghua.edu.cn/simple/{}/');
  });

  it('中国区且未设置镜像：npm 走 npmmirror、pip 走清华，npmmirror 联动 node runtime 镜像', async () => {
    mockIsInChina.mockReturnValue(true);
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.NPM_CONFIG_REGISTRY).toBe('https://registry.npmmirror.com');
    expect(env.npm_config_registry).toBe('https://registry.npmmirror.com');
    expect(env.PIP_INDEX_URL).toBe('https://pypi.tuna.tsinghua.edu.cn/simple');
    expect(env.MISE_PIPX_REGISTRY_URL).toBe('https://pypi.tuna.tsinghua.edu.cn/simple/{}/');
    expect(env.NODEJS_ORG_MIRROR).toBe('https://npmmirror.com/mirrors/node');
  });

  it('中国区已显式配置 npmRegistry：不覆盖用户设置，也不触发 node 镜像联动', async () => {
    mockInstallSettings({ npmRegistry: 'https://registry.example.com' });
    mockIsInChina.mockReturnValue(true);
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.NPM_CONFIG_REGISTRY).toBe('https://registry.example.com');
    expect(env.NODEJS_ORG_MIRROR).toBeUndefined();
  });

  it('verifySignatures=true：恢复 aqua 默认签名校验（不注入 MISE_AQUA_*）', async () => {
    mockInstallSettings({ verifySignatures: true });
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.MISE_AQUA_COSIGN).toBeUndefined();
    expect(env.MISE_AQUA_SLSA).toBeUndefined();
    expect(env.MISE_AQUA_MINISIGN).toBeUndefined();
    expect(env.MISE_AQUA_GITHUB_ATTESTATIONS).toBeUndefined();
  });

  it('白名单透传代理环境变量，且 PATH 前置 mise shims 与 bin 目录', async () => {
    const restoreProxy = setProcessEnv('HTTPS_PROXY', 'http://proxy:8080');
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.HTTPS_PROXY).toBe('http://proxy:8080');
    expect(env.PATH).toContain('/fake/mise/shims');
    expect(env.PATH).toContain('/fake/bin');
    restoreProxy();
  });

  it('设置字段非法（非字符串）时回退默认空串，不崩溃', async () => {
    mockInstallSettings({ npmRegistry: 123, verifySignatures: 'yes' });
    fakeChild({ stdout: '2.5.0\n' });
    await getLatestVersion('@anthropic-ai/claude-code', claudePreset);
    const env = spawnCallEnv(0);
    expect(env.NPM_CONFIG_REGISTRY).toBeUndefined();
    expect(env.MISE_AQUA_COSIGN).toBe('false');
  });
});