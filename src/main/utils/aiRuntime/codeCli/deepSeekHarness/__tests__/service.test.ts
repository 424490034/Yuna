// info DeepSeek Harness（DSH）托管服务单元测试
// info 同步自 cherry-studio 的 DeepSeekHarnessService.test.ts，按 yuan 模块单例（无生命周期容器）适配

import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';

// info 顶层 mock 工厂先于模块体执行，仅返回 jest.fn/实际实现，不引用外部变量（ts-jest 无 hoist）
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
  execFile: jest.fn(),
}));

jest.mock('../config', () => {
  const actual = jest.requireActual('../config');
  return {
    ...actual,
    writeDeepSeekHarnessConfig: jest.fn(),
    rollbackDeepSeekHarnessConfig: jest.fn(),
  };
});

jest.mock('../../systemProbe', () => {
  const actual = jest.requireActual('../../systemProbe');
  return { ...actual, probeSystemExecutable: jest.fn() };
});

jest.mock('../../../../openclaw/utils/secure-storage', () => {
  const actual = jest.requireActual('../../../../openclaw/utils/secure-storage');
  return { ...actual, getApiKey: jest.fn() };
});

jest.mock('../../../../openclaw/services/providers/provider-service', () => {
  const actual = jest.requireActual(
    '../../../../openclaw/services/providers/provider-service',
  );
  return { ...actual, getProviderService: jest.fn() };
});

jest.mock('../../../runtimes/claudeCode/settingsBuilder', () => ({
  resolveApiGatewayRuntime: jest.fn(),
}));

// info 控制 dsh 二进制定位：mock mise 目录为不存在路径，强制走 probeSystemExecutable 分支
jest.mock('../../../../binary/binaryEnv', () => ({
  getMiseShimsDir: () => '/mock/mise/shims',
  getMiseBinDir: () => '/mock/mise/bin',
  getBinaryExecutionEnv: () => ({}),
}));

// info 被替换依赖的句柄（与 service.ts 引用同一批实例）
import { execFile, spawn } from 'node:child_process';
import {
  rollbackDeepSeekHarnessConfig,
  writeDeepSeekHarnessConfig,
  type DeepSeekHarnessConfigReceipt,
} from '../config';
import { probeSystemExecutable } from '../../systemProbe';
import { getApiKey } from '../../../../openclaw/utils/secure-storage';
import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import type { ProviderService } from '../../../../openclaw/services/providers/provider-service';
import { resolveApiGatewayRuntime } from '../../../runtimes/claudeCode/settingsBuilder';
import type { ProviderAccount } from '../../../../openclaw/shared/providers/types';
import {
  getDeepSeekHarnessStatus,
  startDeepSeekHarness,
  stopDeepSeekHarness,
} from '../service';

// info 将被 jest.mock 替换的函数转成 jest.MockedFunction，使 mock 方法具备类型签名
const mockSpawn = spawn as jest.MockedFunction<typeof spawn>;
const mockExecFile = execFile as jest.MockedFunction<typeof execFile>;
const mockRollbackConfig =
  rollbackDeepSeekHarnessConfig as jest.MockedFunction<
    typeof rollbackDeepSeekHarnessConfig
  >;
const mockWriteConfig = writeDeepSeekHarnessConfig as jest.MockedFunction<
  typeof writeDeepSeekHarnessConfig
>;
const mockProbeSystemExecutable =
  probeSystemExecutable as jest.MockedFunction<typeof probeSystemExecutable>;
const mockGetApiKey = getApiKey as jest.MockedFunction<typeof getApiKey>;
const mockGetProviderService = getProviderService as jest.MockedFunction<
  typeof getProviderService
>;
const mockResolveApiGatewayRuntime =
  resolveApiGatewayRuntime as jest.MockedFunction<
    typeof resolveApiGatewayRuntime
  >;

// info 受测模块单例状态不可重置，测试通过每次启停收敛到 stopped 保证隔离，见 beforeEach/afterEach

// info 测试环境缺 AbortSignal.timeout（service.assertWebReady 依赖），用真实定时器回退补全
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}

// info 仿真的可读流（EventEmitter + off/resume，对齐 node 子进程 stdin/stdout/stdin 行为）
function streamLike(): EventEmitter {
  return Object.assign(new EventEmitter(), { resume: (): void => undefined });
}

// info 仿真的 DSH 子进程（EventEmitter + stdout/stderr 流 + pid/退出码）
class FakeChild extends EventEmitter {
  stdout = streamLike();
  stderr = streamLike();
  pid: number;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  close(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.exitCode !== null || this.signalCode !== null) return;
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
  }
}

const directAccount: ProviderAccount = {
  id: 'anthropic',
  vendorId: 'anthropic',
  label: 'Anthropic',
  authMode: 'api_key',
  baseUrl: 'https://api.anthropic.com',
  apiProtocol: 'anthropic-messages',
  enabled: true,
  isDefault: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const directInput = {
  mode: 'direct' as const,
  uniqueModelId: 'anthropic/claude-sonnet',
  agentPreset: 'inherit' as const,
  permissionMode: 'workspace-write' as const,
};

const receipt: DeepSeekHarnessConfigReceipt = {
  credentials: { filePath: '/mock/.dsh/.credentials.yaml', written: 'c' },
  settings: { filePath: '/mock/.dsh/settings.yaml', written: 's' },
};

const READY_URL = 'http://127.0.0.1:43123';

// info 保存原始 fetch 以便每个用例结束还原（环境无 jest.stubGlobal）
const originalFetch = globalThis.fetch;

// info 带超时护栏的 stop：避免任何遗留状态导致 hook 永久挂起
function stopGuarded(): Promise<void> {
  return Promise.race([
    stopDeepSeekHarness(),
    new Promise<void>((resolve) => setTimeout(resolve, 500)),
  ]);
}

describe('DeepSeek Harness service', () => {
  const children: FakeChild[] = [];

  beforeEach(async () => {
    jest.useRealTimers();
    jest.resetAllMocks();
    children.length = 0;
    mockProbeSystemExecutable.mockResolvedValue('/usr/local/bin/dsh');
    mockWriteConfig.mockResolvedValue(receipt);
    mockRollbackConfig.mockResolvedValue(true);
    mockGetApiKey.mockResolvedValue('sk-direct');
    mockGetProviderService.mockReturnValue(({
      getAccount: jest.fn(async () => directAccount),
      listAccounts: jest.fn(async () => [directAccount]),
    } as unknown) as ProviderService);
    mockExecFile.mockImplementation((_file, args, _opts, cb) => {
      // info 仅关闭真正仍在运行的子进程：exitCode/signalCode 任一已置位即为已退出，
      // info 否则会误命中已停止的遗留子进程（signalCode 已置位但 exitCode 仍为 null）
      const active = children.find(
        (child) => child.exitCode === null && child.signalCode === null,
      );
      if (active) {
        queueMicrotask(() =>
          active.close(null, Array.isArray(args) && args.includes('/F') ? 'SIGKILL' : 'SIGTERM'),
        );
      }
      cb?.(null, '', '');
      return undefined as unknown as ChildProcess;
    });
    mockSpawn.mockImplementation((_file, _args, _opts) => undefined as unknown as ChildProcess);
    mockResolveApiGatewayRuntime.mockResolvedValue(null);

    globalThis.fetch = (async () => {
      // info 最小 Response 蕴含：status 200 + body.cancel
      return { status: 200, body: { cancel: jest.fn(async () => undefined) } } as unknown as Response;
    }) as unknown as typeof fetch;

    jest
      .spyOn(process, 'kill')
      .mockImplementation(((pid: number, signal?: NodeJS.Signals): boolean => {
        // info 将负 pid（进程组）终止落到对应仿真子进程，使其发出 close 让 waitForTermination 收敛
        const child = children.find((candidate) => -candidate.pid === pid);
        if (child) queueMicrotask(() => child.close(null, signal ?? 'SIGTERM'));
        return true;
      }) as typeof process.kill);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await stopGuarded();
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  // info 生成一个输出就绪 URL 的子进程，并在微任务中写入 stdout
  function readyChild(): FakeChild {
    const child = new FakeChild(41000 + children.length);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => {
      queueMicrotask(() => child.stdout.emit('data', Buffer.from(`dsh web: ${READY_URL}\n`)));
      return child as unknown as ChildProcess;
    });
    return child;
  }

  it('direct 模式成功：spawn 参数正确并注入 DSH_PERMISSION_MODE，返回就绪 URL', async () => {
    readyChild();
    const result = await startDeepSeekHarness(directInput);

    expect(result).toEqual({ success: true, url: READY_URL });
    expect(mockSpawn).toHaveBeenCalledWith(
      '/usr/local/bin/dsh',
      ['web', '--host', '127.0.0.1', '--port', '0'],
      expect.objectContaining({ detached: process.platform !== 'win32' }),
    );
    const spawnOpts = mockSpawn.mock.calls[0][2] as { env: NodeJS.ProcessEnv };
    expect(spawnOpts.env).toHaveProperty('DSH_PERMISSION_MODE', 'workspace-write');
    expect(spawnOpts.env).toHaveProperty('DSH_HOME', expect.stringContaining('.dsh'));
    expect(getDeepSeekHarnessStatus()).toEqual({ status: 'running', url: READY_URL });
  });

  it('传入 workspaceDir 时以项目目录作为 dsh web 的启动 cwd', async () => {
    readyChild();
    const result = await startDeepSeekHarness({
      ...directInput,
      workspaceDir: '/mock/project/a',
    });

    expect(result).toEqual({ success: true, url: READY_URL });
    const spawnOpts = mockSpawn.mock.calls[0][2] as { cwd: string };
    expect(spawnOpts.cwd).toBe('/mock/project/a');
  });

  it('direct 模式解析供应商端点并注入 API Key，受管凭据 env 被清理', async () => {
    readyChild();
    const result = await startDeepSeekHarness(directInput);
    expect(result).toEqual({ success: true, url: READY_URL });

    expect(mockWriteConfig).toHaveBeenCalledWith(
      expect.stringContaining('.dsh'),
      expect.objectContaining({ credentialValue: 'sk-direct' }),
    );
    // info 本应用注入的受管凭据参考键不应透传到子进程 env
    const spawnOpts = mockSpawn.mock.calls[0][2] as { env: NodeJS.ProcessEnv };
    for (const key of Object.keys(spawnOpts.env)) {
      expect(/^YUAN_CODEMATE_(?:[A-F0-9]{12}|GATEWAY)_API_KEY$/i.test(key)).toBe(false);
    }
  });

  it('网关模式：走本地网关地址/密钥/模型重写', async () => {
    readyChild();
    mockResolveApiGatewayRuntime.mockResolvedValue({
      baseUrl: 'http://127.0.0.1:23333',
      apiKey: 'gateway-key',
    });

    const result = await startDeepSeekHarness({
      mode: 'gateway',
      uniqueModelId: 'anthropic/claude-sonnet',
      agentPreset: 'code',
      permissionMode: 'read-only',
    });

    expect(result).toEqual({ success: true, url: READY_URL });
    expect(mockWriteConfig).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        route: 'yuan-codemate-gateway',
        credentialRef: 'YUAN_CODEMATE_GATEWAY_API_KEY',
        credentialValue: 'gateway-key',
        protocol: 'openai-completions',
        baseUrl: 'http://127.0.0.1:23333/v1',
        modelId: 'anthropic:claude-sonnet',
        agentPreset: 'code',
      }),
    );
    const spawnOpts = mockSpawn.mock.calls[0][2] as { env: NodeJS.ProcessEnv };
    expect(spawnOpts.env).toHaveProperty('DSH_PERMISSION_MODE', 'read-only');
  });

  it('权限模式变化时仅重启受管子进程并更新 DSH_PERMISSION_MODE', async () => {
    readyChild();
    const first = await startDeepSeekHarness(directInput);
    expect(first).toEqual({ success: true, url: READY_URL });

    readyChild();
    const second = await startDeepSeekHarness({ ...directInput, permissionMode: 'read-only' });
    expect(second).toEqual({ success: true, url: READY_URL });

    expect(mockSpawn).toHaveBeenCalledTimes(2);
    const spawnOpts = mockSpawn.mock.calls[1][2] as { env: NodeJS.ProcessEnv };
    expect(spawnOpts.env).toHaveProperty('DSH_PERMISSION_MODE', 'read-only');
  });

  it('running 且权限模式一致时幂等：仅同步配置并复用现有 URL', async () => {
    readyChild();
    const first = await startDeepSeekHarness(directInput);
    expect(first).toEqual({ success: true, url: READY_URL });

    mockSpawn.mockClear();
    const second = await startDeepSeekHarness(directInput);
    expect(second).toEqual({ success: true, url: READY_URL });
    expect(mockSpawn).not.toHaveBeenCalled();
    expect(mockWriteConfig).toHaveBeenCalledTimes(2);
  });

  it('多个并发启动串行化为单个子进程', async () => {
    readyChild();
    const [first, second] = await Promise.all([
      startDeepSeekHarness(directInput),
      startDeepSeekHarness(directInput),
    ]);

    expect(first).toEqual({ success: true, url: READY_URL });
    expect(second).toEqual(first);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(mockWriteConfig).toHaveBeenCalledTimes(2);
  });

  it('OAuth 账户拒绝 direct 模式，指示须走本地网关，且不写盘不 spawn', async () => {
    const oauthAccount: ProviderAccount = {
      ...directAccount,
      authMode: 'oauth_device',
    };
    mockGetProviderService.mockReturnValue(({
      getAccount: jest.fn(async () => oauthAccount),
      listAccounts: jest.fn(async () => [oauthAccount]),
    } as unknown) as ProviderService);

    const result = await startDeepSeekHarness(directInput);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.message).toContain('OAuth');
    expect(mockWriteConfig).not.toHaveBeenCalled();
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('子进程就绪前退出：回滚配置并脱敏诊断消息', async () => {
    const child = new FakeChild(42000);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => {
      queueMicrotask(() => child.stderr.emit('data', Buffer.from('Authorization: Bearer sk-direct\n')));
      queueMicrotask(() => child.close(1, null));
      return child as unknown as ChildProcess;
    });

    const result = await startDeepSeekHarness(directInput);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.message).not.toContain('sk-direct');
    }
    expect(mockRollbackConfig).toHaveBeenCalledTimes(1);
  });

  it('子进程静默超时：回滚配置并返回超时错误', async () => {
    jest.useFakeTimers();
    const child = new FakeChild(42001);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => {
      // info 静默子进程，不输出任何 URL
      return child as unknown as ChildProcess;
    });

    const start = startDeepSeekHarness(directInput);
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(30_000);
    const result = await start;
    jest.useRealTimers();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.message).toContain('超时');
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(mockRollbackConfig).toHaveBeenCalledTimes(1);
    expect(getDeepSeekHarnessStatus().status).toBe('error');
  });
});