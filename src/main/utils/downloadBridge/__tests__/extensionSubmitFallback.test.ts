import { createRequire } from 'node:module';
import path from 'node:path';

/** 提交结果 */
interface SubmitResult {
  /** 是否成功 */
  ok: boolean;
  /** 任务标识 */
  taskId?: string;
  /** 实际通道 */
  transport?: string;
  /** 失败原因 */
  reason?: string;
}

/** 提交服务 */
interface SubmitService {
  /** 提交下载 */
  submitPayload: (payload: Record<string, unknown>) => Promise<SubmitResult>;
}

/** 提交失败结果（含消息） */
interface FailedSubmitResult extends SubmitResult {
  /** 失败消息 */
  message?: string;
}

/** 提交服务工厂 */
interface SubmitServiceModule {
  /** 创建提交服务 */
  createSubmitService: (options: Record<string, unknown>) => SubmitService;
}

/** Node 环境 require */
const nodeRequire = createRequire(__filename);

/** 提交服务模块 */
const submitModule = nodeRequire(
  path.join(
    __dirname,
    '../../../../../resources/download-extension/src/submit-service.js',
  ),
) as SubmitServiceModule;

/** 扩展存储 */
const createStorage = () => ({
  local: {
    set: jest.fn(async () => undefined),
    get: jest.fn(async () => ({})),
  },
});

/** 创建配置 */
const createConfig = () => ({
  token: 'token_abcdefghijklmnopqrstuvwxyz',
  bridgePort: 17832,
  preferNative: true,
});

describe('扩展提交通道回退', () => {
  it('原生通道可用时优先走原生通道', async () => {
    const nativeClient = {
      submit: jest.fn(async () => ({ taskId: 'native-1' })),
      getStatus: () => ({ lastError: '' }),
    };
    const bridgeApi = { submitDownload: jest.fn() };
    const service = submitModule.createSubmitService({
      api: { storage: createStorage(), cookies: undefined },
      bridgeApi,
      nativeClient,
      readConfig: async () => createConfig(),
      setBadge: jest.fn(),
      rememberError: jest.fn(),
      onAuthFailure: jest.fn(),
    });
    const result = await service.submitPayload({ url: 'https://example.com/a.bin' });
    expect(result).toMatchObject({ ok: true, taskId: 'native-1', transport: 'native' });
    expect(bridgeApi.submitDownload).not.toHaveBeenCalled();
  });

  it('原生通道不可用时优先回退 WebSocket', async () => {
    const nativeClient = {
      submit: jest.fn(async () => {
        throw Object.assign(new Error('native-unavailable'), {
          reason: 'native-unavailable',
        });
      }),
      getStatus: () => ({ lastError: '' }),
    };
    const bridgeApi = { submitDownload: jest.fn() };
    const socketClient = {
      isConnected: () => true,
      submit: jest.fn(async () => ({ taskId: 'ws-1' })),
    };
    const service = submitModule.createSubmitService({
      api: { storage: createStorage(), cookies: undefined },
      bridgeApi,
      nativeClient,
      socketClient,
      readConfig: async () => createConfig(),
      setBadge: jest.fn(),
      rememberError: jest.fn(),
      onAuthFailure: jest.fn(),
    });
    const result = await service.submitPayload({ url: 'https://example.com/a.bin' });
    expect(result).toMatchObject({ ok: true, taskId: 'ws-1', transport: 'ws' });
    expect(bridgeApi.submitDownload).not.toHaveBeenCalled();
  });

  it('安全通道均不可用时拒绝明文 HTTP 回退', async () => {
    const nativeClient = {
      submit: jest.fn(async () => {
        throw Object.assign(new Error('native-unavailable'), {
          reason: 'native-unavailable',
        });
      }),
      getStatus: () => ({ lastError: '' }),
    };
    const socketClient = {
      isConnected: () => true,
      submit: jest.fn(async () => {
        throw Object.assign(new Error('ws-unavailable'), {
          reason: 'ws-unavailable',
        });
      }),
    };
    const bridgeApi = {
      submitDownload: jest.fn(async () => ({ taskId: 'bridge-1', duplicate: false })),
    };
    const rememberError = jest.fn();
    const service = submitModule.createSubmitService({
      api: { storage: createStorage(), cookies: undefined },
      bridgeApi,
      nativeClient,
      socketClient,
      readConfig: async () => createConfig(),
      setBadge: jest.fn(),
      rememberError,
      onAuthFailure: jest.fn(),
    });
    const result = await service.submitPayload({ url: 'https://example.com/a.bin' });
    expect(result).toMatchObject({ ok: false, reason: 'bridge-secure-required' });
    expect(bridgeApi.submitDownload).not.toHaveBeenCalled();
    expect(rememberError).toHaveBeenCalledWith(
      'bridge-secure-required',
      expect.stringContaining('安全通道'),
    );
  });

  it('媒体受保护时不回退且返回失败', async () => {
    const nativeClient = {
      submit: jest.fn(async () => {
        throw Object.assign(new Error('unsupported'), { reason: 'media-protected' });
      }),
      getStatus: () => ({ lastError: '' }),
    };
    const bridgeApi = { submitDownload: jest.fn() };
    const service = submitModule.createSubmitService({
      api: { storage: createStorage(), cookies: undefined },
      bridgeApi,
      nativeClient,
      readConfig: async () => createConfig(),
      setBadge: jest.fn(),
      rememberError: jest.fn(),
      onAuthFailure: jest.fn(),
    });
    const result = await service.submitPayload({ url: 'https://example.com/a.m3u8' });
    expect(result).toMatchObject({ ok: false, reason: 'media-protected' });
    expect(bridgeApi.submitDownload).not.toHaveBeenCalled();
  });

  it('安全通道不可用时错误消息携带可诊断状态与自救指引', async () => {
    const nativeClient = {
      submit: jest.fn(async () => {
        throw Object.assign(new Error('native-unavailable'), {
          reason: 'native-unavailable',
        });
      }),
      getStatus: () => ({ lastError: 'native-unavailable' }),
    };
    const socketClient = {
      isConnected: () => false,
      getStatus: () => ({
        connected: false,
        port: 17833,
        lastError: 'bridge-unavailable',
        lastCloseCode: 1006,
        protocolMismatch: false,
        fatal: false,
      }),
      submit: jest.fn(),
    };
    const rememberError = jest.fn();
    const service = submitModule.createSubmitService({
      api: { storage: createStorage(), cookies: undefined },
      bridgeApi: { submitDownload: jest.fn() },
      nativeClient,
      socketClient,
      readConfig: async () => createConfig(),
      setBadge: jest.fn(),
      rememberError,
      onAuthFailure: jest.fn(),
    });
    const result = (await service.submitPayload({
      url: 'https://example.com/a.bin',
    })) as FailedSubmitResult;
    expect(result).toMatchObject({ ok: false, reason: 'bridge-secure-required' });
    expect(result.message).toContain('ws=disconnected');
    expect(result.message).toContain('port=17833');
    expect(result.message).toContain('bridge-unavailable');
    expect(result.message).toContain('native-unavailable');
    expect(result.message).toContain('重新配对');
    expect(rememberError).toHaveBeenCalledWith(
      'bridge-secure-required',
      expect.stringContaining('port=17833'),
    );
  });

  it('协议不支持视为终态错误，不再尝试后续通道', async () => {
    const nativeClient = {
      submit: jest.fn(async () => {
        throw Object.assign(new Error('不支持的下载协议'), {
          reason: 'unsupported-protocol',
        });
      }),
      getStatus: () => ({ lastError: '' }),
    };
    const socketClient = {
      isConnected: () => true,
      submit: jest.fn(),
    };
    const bridgeApi = { submitDownload: jest.fn() };
    const rememberError = jest.fn();
    const service = submitModule.createSubmitService({
      api: { storage: createStorage(), cookies: undefined },
      bridgeApi,
      nativeClient,
      socketClient,
      readConfig: async () => createConfig(),
      setBadge: jest.fn(),
      rememberError,
      onAuthFailure: jest.fn(),
    });
    const result = await service.submitPayload({
      url: 'blob:https://example.com/abc',
    });
    expect(result).toMatchObject({
      ok: false,
      reason: 'unsupported-protocol',
    });
    expect(socketClient.submit).not.toHaveBeenCalled();
    expect(bridgeApi.submitDownload).not.toHaveBeenCalled();
  });
});
