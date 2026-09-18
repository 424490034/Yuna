/**
 * terminalCodeCliProfiles 测试 — codeCli 动态终端 profile 枚举编排
 *
 * 覆盖：terminal 型过滤 / 未装跳过 / 未配置模型跳过 / managed shim 路径 /
 * system cmd shim 宿主 / system 直接 spawn / shim 缺失跳过 / 单工具异常隔离
 */

// info mock codeCli 运行时：编排层仅验证调用与装配，探测/解析/env 构建细节由各自模块覆盖
jest.mock('../../../../nodeServer/server/ai/codeCli/runtime', () => ({
  detectToolSource: jest.fn(),
  resolveToolProvider: jest.fn(),
  buildLaunchEnv: jest.fn(),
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

import { listCodeCliTerminalProfiles } from '../terminalCodeCliProfiles';
import {
  detectToolSource,
  resolveToolProvider,
  buildLaunchEnv,
} from '../../../../nodeServer/server/ai/codeCli/runtime';
import { probeSystemExecutable } from '../../../../aiRuntime/codeCli/systemProbe';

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

  it('managed：shell 为 mise shim 绝对路径（win32 补 .exe），env 含隔离环境与凭据', async () => {
    const profiles = await listCodeCliTerminalProfiles();
    const claude = profiles.find((p) => p.id === 'builtin:codecli-claude-code');
    expect(claude).toBeDefined();
    expect(claude?.shell).toBe('C:\\isolated\\shims\\claude.exe');
    expect(claude?.args).toBe('');
    const envLines = (claude?.env ?? '').split('\n');
    expect(envLines).toContain('MISE_DATA_DIR=C:\\isolated\\mise');
    expect(envLines).toContain('PATH=C:\\isolated\\shims;C:\\Windows');
    expect(envLines).toContain('ANTHROPIC_MODEL=claude-sonnet-5');
    expect(claude?.name).toBe('Claude Code');
  });

  it('system + .cmd shim：cmd 宿主承载（/d /k call），env 仅凭据（ambient 由 pty 基底提供）', async () => {
    process.env.ComSpec = 'C:\\Windows\\system32\\cmd.exe';
    try {
      const profiles = await listCodeCliTerminalProfiles();
      const qwen = profiles.find((p) => p.id === 'builtin:codecli-qwen-code');
      expect(qwen?.shell).toBe('C:\\Windows\\system32\\cmd.exe');
      expect(qwen?.args).toBe('/d /k call "C:\\npm\\qwen.cmd"');
      const envLines = (qwen?.env ?? '').split('\n').filter(Boolean);
      expect(envLines).toEqual(['QWEN_API_KEY_ENV_X=k']);
    } finally {
      delete process.env.ComSpec;
    }
  });

  it('system + .exe 路径：pty 直接 spawn，无宿主包装', async () => {
    mockProbe.mockResolvedValue('C:\\npm\\qwen.exe');
    const profiles = await listCodeCliTerminalProfiles();
    const qwen = profiles.find((p) => p.id === 'builtin:codecli-qwen-code');
    expect(qwen?.shell).toBe('C:\\npm\\qwen.exe');
    expect(qwen?.args).toBe('');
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
