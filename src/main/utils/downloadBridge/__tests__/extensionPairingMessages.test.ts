import { createRequire } from 'node:module';
import path from 'node:path';

/** Node 环境 require */
const nodeRequire = createRequire(__filename);

/** 配对消息模块（副作用注册 YunaPairingMessages） */
nodeRequire(
  path.join(
    __dirname,
    '../../../../../resources/download-extension/src/pairing-messages.js',
  ),
);

/** 配对会话返回 */
interface PairedResult {
  /** 下发令牌 */
  token: string;
  /** 客户端标识 */
  clientId: string;
  /** 实际桥端口 */
  bridgePort: number;
}

/** 配对调用入参 */
interface PairCall {
  /** 扩展配置 */
  config: { bridgePort: number; installationId: string };
  /** 归一化配对码 */
  code: string;
}

/** 消息处理器 */
type MessageHandler = (
  message: Record<string, unknown>,
) => Promise<{ ok: boolean; reason?: string; message?: string; port?: number }>;

/** 消息处理模块 */
interface PairingMessagesModule {
  /** 创建消息处理器 */
  createMessageHandler: (options: Record<string, unknown>) => MessageHandler;
}

/** 被测工厂 */
const pairingModule = (
  globalThis as unknown as Record<string, PairingMessagesModule>
).YunaPairingMessages;

/** 扩展侧策略桩（保留待测端口校验语义） */
const policyStub = {
  normalizePairingCode: (value: string): string => value.trim(),
  isValidPort: (port: number): boolean =>
    Number.isInteger(port) && port > 0 && port < 65536,
};

/**
 * 创建处理器
 * @param overrides 依赖覆盖
 * @returns 消息处理器
 */
const createHandler = (
  overrides: Record<string, unknown> = {},
): { handler: MessageHandler; bridgeApi: { pairWithBridge: jest.Mock } } => {
  const bridgeApi = {
    pairWithBridge: jest.fn(
      async (input: PairCall): Promise<PairedResult> => ({
        token: 'token_abc',
        clientId: 'client_abc',
        bridgePort: input.config.bridgePort,
      }),
    ),
  };
  const handler = pairingModule.createMessageHandler({
    api: {
      storage: { local: { set: jest.fn(async () => undefined), get: jest.fn(async () => ({})) } },
      runtime: {
        getURL: (): string => 'chrome-extension://ogfemejcaejnmpkidbcjefgehddmfndh/',
        id: 'ogfemejcaejnmpkidbcjefgehddmfndh',
      },
    },
    policy: policyStub,
    bridgeApi,
    remoteClient: { isConnected: () => false },
    detectBrowser: (): string => 'chromium',
    readConfig: async () => ({
      token: '',
      clientId: '',
      bridgePort: 17832,
      installationId: 'install_1',
      preferNative: true,
    }),
    saveConfig: jest.fn(async (patch: Record<string, unknown>) => patch),
    socketClient: {
      reset: jest.fn(),
      disconnect: jest.fn(),
      connect: jest.fn(),
      isConnected: () => false,
    },
    nativeClient: { reset: jest.fn(), ping: jest.fn(async () => ({ available: false })) },
    rememberError: jest.fn(),
    setBadge: jest.fn(),
    getTakeoverConfig: jest.fn(async () => ({})),
    saveTakeoverConfig: jest.fn(),
    ...overrides,
  });
  return { handler, bridgeApi };
};

describe('扩展配对端口校验', () => {
  it('端口非法时显式拒绝且不发起配对请求', async () => {
    const { handler, bridgeApi } = createHandler();
    const result = await handler({ type: 'pair', code: 'ABC123', port: 0 });

    expect(result).toMatchObject({ ok: false, reason: 'invalid-port' });
    expect(result.message).toContain('本地桥端口无效');
    expect(bridgeApi.pairWithBridge).not.toHaveBeenCalled();
  });

  it('端口合法时以该端口发起配对并回写存储', async () => {
    const storage = { local: { set: jest.fn(async () => undefined), get: jest.fn(async () => ({})) } };
    const { handler, bridgeApi } = createHandler({
      api: {
        storage,
        runtime: {
          getURL: (): string => 'chrome-extension://ogfemejcaejnmpkidbcjefgehddmfndh/',
          id: 'ogfemejcaejnmpkidbcjefgehddmfndh',
        },
      },
    });
    const result = await handler({ type: 'pair', code: 'ABC123', port: 17833 });

    expect(result).toMatchObject({ ok: true, port: 17833 });
    expect(storage.local.set).toHaveBeenCalledWith({ bridgePort: 17833 });
    expect(bridgeApi.pairWithBridge).toHaveBeenCalledTimes(1);
    const call = bridgeApi.pairWithBridge.mock.calls[0][0];
    expect(call.config.bridgePort).toBe(17833);
  });
});
