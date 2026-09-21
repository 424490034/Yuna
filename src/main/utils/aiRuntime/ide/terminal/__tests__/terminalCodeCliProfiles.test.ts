/**
 * terminalCodeCliProfiles 测试 — codeCli 动态终端 profile 枚举编排
 *
 * 覆盖：terminal 型过滤 / 未装跳过 / 未配置模型跳过 / managed shim 路径 /
 * system cmd shim 宿主 / system 直接 spawn / shim 缺失跳过 / 单工具异常隔离
 */

// info mock codeCli 运行时：编排层仅验证调用与装配，探测/解析/env 构建细节由各自模块覆盖
// info stripModelProviderPrefix 内联真实剥前缀语义（实现侧模型判定依赖它）
jest.mock('../../../../nodeServer/server/ai/codeCli/runtime', () => ({
  detectToolSource: jest.fn(),
  resolveToolProvider: jest.fn(),
  buildLaunchEnv: jest.fn(),
  stripModelProviderPrefix: (modelId: string, providerId?: string) =>
    providerId && modelId.startsWith(`${providerId}/`) ? modelId.slice(providerId.length + 1) : modelId,
}));

// info mock 系统可执行探测（system 来源路径回填）
jest.mock('../../../../aiRuntime/codeCli/systemProbe', () => ({
  probeSystemExecutable: jest.fn(),
}));

// info mock 二进制环境：隔离真实 home 目录依赖
jest.mock('../../../../binary/binaryEnv', () => ({
  getMiseShimsDir: jest.fn(() => 'C:\\isolated\\shims'),
  getBinaryEnv: jest.fn(() => ({
    PATH: 'C:\\isolated\\shims;C:\\Windows',
    MISE_DATA_DIR: 'C:\\isolated\\mise',
  })),
}));

// info mock existsSync：控制 managed shim 是否在盘
const existsSyncMock = jest.fn<boolean, [string]>(() => true);
jest.mock('node:fs', () => ({
  ...(jest.requireActual('node:fs') as object),
  existsSync: (path: string) => existsSyncMock(path),
}));

// info mock 工具 preset 集合：3 个定制条目覆盖 terminal-managed / terminal-system / web 型
jest.mock('../../../../../../shared/data/presets/codeCliTools', () => ({
  CODE_CLI_TOOL_PRESETS: [
    {
      id: 'claude-code',
      name: 'Claude Code',
      executable: 'claude',
      launchKind: 'terminal',
    },
    {
      id: 'hermes',
      name: 'Hermes',
      executable: 'hermes',
      launchKind: 'web',
    },
    {
      id: 'qwen-code',
      name: 'Qwen Code',
      executable: 'qwen',
      launchKind: 'terminal',
    },
  ],
}));

// info mock 工具状态存储：面板 provider 绑定与所选模型（采用 launch.ts 启动语义）
// info 工厂内联 mock（避免引用外部变量受 ts-jest hoisting 时序影响），经模块引用取 jest.Mock
jest.mock('../../../../nodeServer/store/ai/binaryPreference', () => ({
  BinaryPreferenceStore: { getToolStates: jest.fn() },
}));

import { listCodeCliTerminalProfiles, invalidateCodeCliProfileCache, refreshCodeCliTerminalProfiles } from '../terminalCodeCliProfiles';
import {
  detectToolSource,
  resolveToolProvider,
  buildLaunchEnv,
} from '../../../../nodeServer/server/ai/codeCli/runtime';
import { BinaryPreferenceStore } from '../../../../nodeServer/store/ai/binaryPreference';
import { probeSystemExecutable } from '../../../../aiRuntime/codeCli/systemProbe';

/** 工具状态读取 mock（面板 provider 绑定数据源） */
const mockGetToolStates = BinaryPreferenceStore.getToolStates as jest.Mock;

/** 安装来源探测 mock */
const mockDetect = detectToolSource as jest.MockedFunction<typeof detectToolSource>;
/** provider 解析 mock */
const mockResolve = resolveToolProvider as jest.MockedFunction<typeof resolveToolProvider>;
/** 启动 env 构建 mock */
const mockBuildEnv = buildLaunchEnv as jest.MockedFunction<typeof buildLaunchEnv>;
/** 系统探测 mock */
const mockProbe = probeSystemExecutable as jest.MockedFunction<typeof probeSystemExecutable>;

/** 构造已配置 provider（含模型） */
function makeResolved(model: string) {
  return {
    apiKey: 'sk-test',
    baseUrl: 'https://api.example.com',
    model,
    providerName: 'test-provider',
  };
}

beforeEach(() => {
  mockDetect.mockReset();
  mockResolve.mockReset();
  mockBuildEnv.mockReset();
  mockProbe.mockReset();
  existsSyncMock.mockReset();
  existsSyncMock.mockReturnValue(true);
  // info 缓存跨用例共享（模块级），每用例前强制失效保证 mock 场景独立
  invalidateCodeCliProfileCache();
  // info 默认面板绑定：两工具均已有 current（账户自带主模型，面板未显式选模型）
  mockGetToolStates.mockReset();
  mockGetToolStates.mockResolvedValue({
    'claude-code': { current: 'claude-provider', providers: {} },
    'qwen-code': { current: 'qwen-provider', providers: {} },
  });
  // info claude-code=托管已装；qwen-code=系统已装（默认场景，.cmd shim）
  mockDetect.mockImplementation(async (toolId: string) => {
    if (toolId === 'claude-code') return 'managed' as const;
    if (toolId === 'qwen-code') return 'system' as const;
    return null;
  });
  mockResolve.mockImplementation(async (toolId: string) => {
    if (toolId === 'claude-code') return makeResolved('claude-sonnet-5');
    if (toolId === 'qwen-code') return makeResolved('qwen3-max');
    return null;
  });
  mockBuildEnv.mockImplementation((preset) => {
    const env: Record<string, string> = {};
    if (preset?.id === 'claude-code') {
      env.ANTHROPIC_MODEL = 'claude-sonnet-5';
    }
    if (preset?.id === 'qwen-code') {
      env.QWEN_API_KEY_ENV_X = 'k';
    }
    return env;
  });
  mockProbe.mockImplementation(async (name: string) =>
    name === 'qwen' ? 'C:\\npm\\qwen.cmd' : null
  );
});

describe('listCodeCliTerminalProfiles', () => {
  it('terminal 型 + 已装 + 已配置模型 → 两个动态 profile', async () => {
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles.map((p) => p.id)).toEqual([
      'builtin:codecli-claude-code',
      'builtin:codecli-qwen-code',
    ]);
  });

  it('managed：win32 PowerShell 宿主展开（登录脚本敲入 CLI），env 含隔离环境与凭据', async () => {
    const profiles = await listCodeCliTerminalProfiles();
    const claude = profiles.find((p) => p.id === 'builtin:codecli-claude-code');
    expect(claude).toBeDefined();
    // info existsSync mock=true → PowerShell 7 候选路径命中
    expect(claude?.shell).toBe('C:\\Program Files\\PowerShell\\7\\pwsh.exe');
    // info 宿主仅 -NoLogo 交互态，CLI 启动命令经登录脚本敲入（规避 -Command 自动执行 TTY 静默退出）
    expect(claude?.args).toBe('-NoLogo');
    expect(claude?.loginScripts).toEqual([
      { expect: '', send: `& 'C:\\isolated\\shims\\claude.exe'`, isRegex: false, optional: false },
    ]);
    const envLines = (claude?.env ?? '').split('\n');
    expect(envLines).toContain('MISE_DATA_DIR=C:\\isolated\\mise');
    expect(envLines).toContain('PATH=C:\\isolated\\shims;C:\\Windows');
    expect(envLines).toContain('ANTHROPIC_MODEL=claude-sonnet-5');
    expect(claude?.name).toBe('Claude Code');
  });

  it('system + .cmd shim：PowerShell 宿主展开，env 仅凭据（ambient 由 pty 基底提供）', async () => {
    const profiles = await listCodeCliTerminalProfiles();
    const qwen = profiles.find((p) => p.id === 'builtin:codecli-qwen-code');
    expect(qwen?.shell).toBe('C:\\Program Files\\PowerShell\\7\\pwsh.exe');
    expect(qwen?.args).toBe('-NoLogo');
    expect(qwen?.loginScripts).toEqual([
      { expect: '', send: `& 'C:\\npm\\qwen.cmd'`, isRegex: false, optional: false },
    ]);
    const envLines = (qwen?.env ?? '').split('\n').filter(Boolean);
    expect(envLines).toEqual(['QWEN_API_KEY_ENV_X=k']);
  });

  it('system + .exe 路径：同样 PowerShell 宿主展开（win32 统一宿主）', async () => {
    mockProbe.mockResolvedValue('C:\\npm\\qwen.exe');
    const profiles = await listCodeCliTerminalProfiles();
    const qwen = profiles.find((p) => p.id === 'builtin:codecli-qwen-code');
    expect(qwen?.shell).toBe('C:\\Program Files\\PowerShell\\7\\pwsh.exe');
    expect(qwen?.args).toBe('-NoLogo');
    expect(qwen?.loginScripts?.[0]?.send).toBe(`& 'C:\\npm\\qwen.exe'`);
  });

  it('PowerShell 7 缺失时回退系统 powershell.exe', async () => {
    existsSyncMock.mockImplementation((path: string) => !String(path).includes('PowerShell'));
    const profiles = await listCodeCliTerminalProfiles();
    const claude = profiles.find((p) => p.id === 'builtin:codecli-claude-code');
    expect(claude?.shell).toBe('powershell.exe');
  });

  it('未安装工具跳过（不触发安装）', async () => {
    mockDetect.mockResolvedValue(null);
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles).toEqual([]);
    expect(mockBuildEnv).not.toHaveBeenCalled();
  });

  it('已装但未配置模型跳过（标准条目判定）', async () => {
    mockResolve.mockImplementation(async (toolId: string) =>
      toolId === 'claude-code'
        ? { apiKey: 'k', baseUrl: 'u', model: null, providerName: 'p' }
        : makeResolved('qwen3-max')
    );
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles.map((p) => p.id)).toEqual(['builtin:codecli-qwen-code']);
  });

  it('无面板绑定（current 空）跳过', async () => {
    mockGetToolStates.mockResolvedValue({});
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles).toEqual([]);
  });

  it('账户无主模型但面板已选模型 → 展示且注入剥前缀的面板模型（对齐启动语义）', async () => {
    mockGetToolStates.mockResolvedValue({
      'claude-code': {
        current: 'custom-customcb',
        providers: { 'custom-customcb': { modelId: 'custom-customcb/deepseek-v4-flash' } },
      },
    });
    mockDetect.mockResolvedValue('system' as const);
    mockProbe.mockResolvedValue('C:\\npm\\claude.exe');
    mockResolve.mockResolvedValue({ apiKey: 'k', baseUrl: 'u', model: null, providerName: 'p' });
    const profiles = await listCodeCliTerminalProfiles();
    const claude = profiles.find((p) => p.id === 'builtin:codecli-claude-code');
    expect(claude).toBeDefined();
    // info win32 统一 PowerShell 宿主，CLI 路径经登录脚本敲入
    expect(claude?.loginScripts?.[0]?.send).toContain('C:\\npm\\claude.exe');
    // info buildLaunchEnv 第三参为面板所选模型（目录 id 已剥 provider 前缀）
    expect(mockBuildEnv).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'claude-code' }),
      expect.objectContaining({ model: null }),
      'deepseek-v4-flash',
    );
  });

  it('面板所选模型优先于账户主模型', async () => {
    mockGetToolStates.mockResolvedValue({
      'claude-code': {
        current: 'p1',
        providers: { p1: { modelId: 'p1/panel-model' } },
      },
    });
    await listCodeCliTerminalProfiles();
    expect(mockBuildEnv).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'claude-code' }),
      expect.objectContaining({ model: 'claude-sonnet-5' }),
      'panel-model',
    );
  });

  it('web 型工具跳过（Hermes/DSH 无终端 CLI 形态）', async () => {
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles.some((p) => p.id === 'builtin:codecli-hermes')).toBe(false);
  });

  it('managed 但 shim 未落盘跳过（mise reshim 未执行的瞬态）', async () => {
    existsSyncMock.mockReturnValue(false);
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles.map((p) => p.id)).toEqual(['builtin:codecli-qwen-code']);
  });

  it('system 但探测路径缺失跳过（状态机与磁盘瞬时不一致）', async () => {
    mockProbe.mockResolvedValue(null);
    const profiles = await listCodeCliTerminalProfiles();
    expect(profiles.map((p) => p.id)).toEqual(['builtin:codecli-claude-code']);
  });

  it('单工具枚举异常不中断整体（异常隔离）', async () => {
    mockDetect.mockImplementation(async (toolId: string) => {
      if (toolId === 'claude-code') throw new Error('store io error');
      return 'managed' as const;
    });
    mockResolve.mockResolvedValue(makeResolved('m1'));
    const profiles = await listCodeCliTerminalProfiles();
    // claude-code 异常跳过，qwen-code 走 managed 分支正常产出
    expect(profiles.map((p) => p.id)).toEqual(['builtin:codecli-qwen-code']);
  });

  it('posix：managed shim 无 .exe 后缀', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      const profiles = await listCodeCliTerminalProfiles();
      const claude = profiles.find((p) => p.id === 'builtin:codecli-claude-code');
      expect(claude?.shell).toBe('C:\\isolated\\shims\\claude');
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(process, 'platform', originalDescriptor);
      }
    }
  });
});

describe('codeCli profile 缓存（15min TTL）', () => {
  it('TTL 内重复枚举命中缓存（不重复探测），refresh 强制失效重建', async () => {
    invalidateCodeCliProfileCache();
    await listCodeCliTerminalProfiles();
    const callsAfterFirst = mockDetect.mock.calls.length;
    // info TTL 内第二次枚举：命中缓存，不再触发探测
    await listCodeCliTerminalProfiles();
    expect(mockDetect.mock.calls.length).toBe(callsAfterFirst);
    // info 强制刷新：失效缓存后重建（探测重新执行）
    const refreshed = await refreshCodeCliTerminalProfiles();
    expect(mockDetect.mock.calls.length).toBe(callsAfterFirst + 2);
    expect(refreshed.map((p) => p.id)).toEqual([
      'builtin:codecli-claude-code',
      'builtin:codecli-qwen-code',
    ]);
  });
});
