import { createRequire } from 'node:module';
import path from 'node:path';

/** Node 环境 require */
const nodeRequire = createRequire(__filename);

/** 扩展常量（模块加载时捕获引用，用例内可直接改字段） */
const bridgeConstants = {
  protocol: 'yuna-download-bridge.v2',
  reconnectBaseMs: 5,
  reconnectMaxMs: 10,
  nativeSubmitTimeoutMs: 1000,
};

/** 握手工厂（模块加载时捕获引用，用例内替换实现） */
const handshakeFactory = {
  createSession: jest.fn(),
};

/** 写入扩展侧全局依赖（socket-client 加载时读取） */
const globals = globalThis as unknown as Record<string, unknown>;
globals.YunaBridgeConstants = bridgeConstants;
globals.YunaSocketHandshake = handshakeFactory;

/** 加载被测扩展脚本（副作用注册 YunaSocketClient） */
nodeRequire(
  path.join(__dirname, '../../../../../resources/download-extension/src/socket-client.js'),
);

/** 扩展配置 */
interface ExtensionConfig {
  /** 配对令牌 */
  token: string;
  /** 客户端标识 */
  clientId: string;
  /** 桥端口 */
  bridgePort: number;
  /** 安装标识 */
  installationId: string;
}

/** 安全会话 */
interface SecureSession {
  /** 处理握手帧 */
  handle: jest.Mock<Promise<Record<string, unknown>>, [unknown]>;
  /** 加密业务帧 */
  seal: jest.Mock<Promise<Uint8Array>, [unknown]>;
  /** 解密业务帧 */
  open: jest.Mock<Promise<unknown>, [Uint8Array]>;
  /** 是否已鉴权 */
  isAuthenticated: () => boolean;
}

/** 连接状态诊断 */
interface SocketStatus {
  /** 是否已连接 */
  connected: boolean;
  /** 最近尝试的桥端口 */
  port: number | null;
  /** 最近错误码 */
  lastError: string;
  /** 最近关闭码 */
  lastCloseCode: number;
  /** 子协议是否不匹配 */
  protocolMismatch: boolean;
  /** 是否因凭据问题终止 */
  fatal: boolean;
}

/** socket 客户端 */
interface SocketClient {
  /** 建立连接 */
  connect: () => Promise<void>;
  /** 主动断开 */
  disconnect: () => void;
  /** 重置终止标记 */
  reset: () => void;
  /** 是否已连接 */
  isConnected: () => boolean;
  /** 读取连接诊断 */
  getStatus: () => SocketStatus;
}

/** 创建客户端选项 */
interface SocketOptions {
  /** 读取配置 */
  getConfig: () => Promise<ExtensionConfig>;
  /** 探测真实桥端口 */
  findPort?: (config: ExtensionConfig) => Promise<number | null>;
  /** 端口漂移回写 */
  onPortDiscovered?: (port: number) => void;
  /** 凭据类失败回调 */
  onAuthError?: (reason: string) => void;
  /** 撤销回调 */
  onRevoked?: () => void;
  /** 连接成功回调 */
  onConnected?: (info: unknown) => void;
}

/** socket 客户端工厂 */
interface SocketModule {
  /** 创建 socket 客户端 */
  createSocketClient: (options: SocketOptions) => SocketClient;
}

/** 被测工厂 */
const socketModule = globals.YunaSocketClient as SocketModule;

/** 模拟 WebSocket（同步触发事件，便于断言时序） */
class MockWebSocket {
  /** 打开态常量 */
  static readonly OPEN = 1;

  /** 已构造实例（按顺序） */
  static instances: MockWebSocket[] = [];

  /** 目标地址 */
  readonly url: string;

  /** 请求的子协议 */
  readonly requestedProtocol: string | undefined;

  /** 服务端回显的子协议 */
  protocol = 'yuna-download-bridge.v2';

  /** 就绪状态 */
  readyState = 0;

  /** 已发送帧 */
  sent: unknown[] = [];

  /** 打开回调 */
  onopen: (() => void) | null = null;

  /** 消息回调 */
  onmessage: ((event: { data: unknown }) => void) | null = null;

  /** 关闭回调 */
  onclose: ((event: { code: number }) => void) | null = null;

  /** 错误回调 */
  onerror: (() => void) | null = null;

  /**
   * 构造实例并登记
   * @param url 目标地址
   * @param requestedProtocol 请求的子协议
   */
  constructor(url: string, requestedProtocol?: string) {
    this.url = url;
    this.requestedProtocol = requestedProtocol;
    MockWebSocket.instances.push(this);
  }

  /**
   * 发送帧
   * @param data 帧内容
   */
  send(data: unknown): void {
    this.sent.push(data);
  }

  /**
   * 主动关闭（同步触发 onclose，模拟浏览器行为）
   * @param code 关闭码
   */
  close(code?: number): void {
    if (this.readyState === 3) {
      return;
    }
    this.readyState = 3;
    this.onclose?.({ code: code ?? 1000 });
  }

  /**
   * 服务端关闭
   * @param code 关闭码
   */
  serverClose(code: number): void {
    if (this.readyState === 3) {
      return;
    }
    this.readyState = 3;
    this.onclose?.({ code });
  }

  /** 触发打开 */
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  /**
   * 投递文本帧
   * @param frame 帧对象
   */
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

/** 等待微任务与宏任务清空 */
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** 等待指定时长 */
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 已创建客户端（用例收尾清理定时器） */
let created: SocketClient[] = [];

/**
 * 创建被测客户端
 * @param overrides 依赖覆盖
 * @returns socket 客户端
 */
const makeClient = (overrides: Partial<SocketOptions> = {}): SocketClient => {
  const client = socketModule.createSocketClient({
    getConfig: async () => ({
      token: 'token_abcdef',
      clientId: 'client_abcdef',
      bridgePort: 17832,
      installationId: 'install_1',
    }),
    findPort: jest.fn(async (config: ExtensionConfig) => config.bridgePort),
    onPortDiscovered: jest.fn(),
    onAuthError: jest.fn(),
    onRevoked: jest.fn(),
    onConnected: jest.fn(),
    ...overrides,
  });
  created.push(client);
  return client;
};

/** 默认握手会话 */
const makeSession = (): SecureSession => ({
  handle: jest.fn(
    async (_frame: unknown): Promise<Record<string, unknown>> => ({}),
  ),
  seal: jest.fn(
    async (_frame: unknown): Promise<Uint8Array> => new Uint8Array([1, 2, 3]),
  ),
  open: jest.fn(async (_data: Uint8Array): Promise<unknown> => ({})),
  isAuthenticated: () => true,
});

beforeEach(() => {
  MockWebSocket.instances = [];
  handshakeFactory.createSession.mockReset();
  handshakeFactory.createSession.mockReturnValue(makeSession());
  globals.WebSocket = MockWebSocket;
  created = [];
});

afterEach(() => {
  created.forEach((client) => client.disconnect());
  created = [];
});

describe('本地桥 WS 连接自愈', () => {
  it('连接前探测真实端口，端口漂移时回写并连接新端口', async () => {
    const findPort = jest.fn(async () => 17833);
    const onPortDiscovered = jest.fn();
    const client = makeClient({ findPort, onPortDiscovered });

    await client.connect();
    await flush();

    expect(findPort).toHaveBeenCalledTimes(1);
    expect(onPortDiscovered).toHaveBeenCalledWith(17833);
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toBe('ws://127.0.0.1:17833/ws');
    expect(MockWebSocket.instances[0].requestedProtocol).toBe(
      'yuna-download-bridge.v2',
    );
  });

  it('桥不可用时不建连，按退避持续重试探测', async () => {
    const findPort = jest.fn(async () => null);
    const client = makeClient({ findPort });

    await client.connect();
    await flush();

    expect(MockWebSocket.instances).toHaveLength(0);
    expect(client.isConnected()).toBe(false);
    expect(client.getStatus()).toMatchObject({
      connected: false,
      lastError: 'bridge-unavailable',
    });

    await sleep(40);
    expect(findPort.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('连接成功后状态诊断复位为已连接', async () => {
    const client = makeClient({ findPort: jest.fn(async () => 17834) });
    const session = makeSession();
    session.handle.mockResolvedValue({ authenticated: true });
    handshakeFactory.createSession.mockReturnValue(session);

    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].deliver({ type: 'secureChallenge' });
    await flush();

    expect(client.isConnected()).toBe(true);
    expect(client.getStatus()).toEqual({
      connected: true,
      port: 17834,
      lastError: '',
      lastCloseCode: 0,
      protocolMismatch: false,
      fatal: false,
    });
  });

  it('服务端回显子协议不匹配时标记诊断且不发起安全握手', async () => {
    const client = makeClient();
    await client.connect();
    await flush();
    const socket = MockWebSocket.instances[0];
    socket.protocol = '';
    socket.open();
    await flush();

    expect(socket.sent).toHaveLength(0);
    expect(client.getStatus()).toMatchObject({
      protocolMismatch: true,
      connected: false,
    });
  });
});

describe('握手失败分级', () => {
  it('凭据被拒时终止重连并回调 onAuthError', async () => {
    const onAuthError = jest.fn();
    const session = makeSession();
    session.handle.mockResolvedValue({ error: 'credentials-rejected' });
    handshakeFactory.createSession.mockReturnValue(session);
    const client = makeClient({ onAuthError });

    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].deliver({ type: 'secureError', code: 'credentials-rejected' });
    await flush();

    expect(onAuthError).toHaveBeenCalledWith('credentials-rejected');
    expect(client.getStatus()).toMatchObject({ fatal: true, connected: false });

    await sleep(40);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('确认值不匹配视为凭据不同步，立即提示重新配对', async () => {
    const onAuthError = jest.fn();
    const session = makeSession();
    session.handle.mockResolvedValue({ error: 'confirmation-failed' });
    handshakeFactory.createSession.mockReturnValue(session);
    const client = makeClient({ onAuthError });

    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].deliver({ type: 'secureError', code: 'confirmation-failed' });
    await flush();

    expect(onAuthError).toHaveBeenCalledWith('confirmation-failed');
    expect(client.getStatus()).toMatchObject({ fatal: true });

    await sleep(40);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('握手帧顺序异常视为凭据不同步，立即提示重新配对', async () => {
    const onAuthError = jest.fn();
    const session = makeSession();
    session.handle.mockResolvedValue({ error: 'handshake-missing' });
    handshakeFactory.createSession.mockReturnValue(session);
    const client = makeClient({ onAuthError });

    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].deliver({ type: 'securePakeB' });
    await flush();

    expect(onAuthError).toHaveBeenCalledWith('handshake-missing');
    expect(client.getStatus()).toMatchObject({ fatal: true });
  });

  it('瞬时握手失败不判死，按退避重新建连', async () => {
    const onAuthError = jest.fn();
    const session = makeSession();
    session.handle.mockResolvedValue({ error: 'challenge-expired' });
    handshakeFactory.createSession.mockReturnValue(session);
    const client = makeClient({ onAuthError });

    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].deliver({ type: 'secureError', code: 'challenge-expired' });
    await flush();

    expect(onAuthError).not.toHaveBeenCalled();
    expect(client.getStatus()).toMatchObject({
      fatal: false,
      lastError: 'challenge-expired',
    });

    await sleep(40);
    expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2);
  });

  it('旧协议关闭码标记版本不匹配但仍保持重连', async () => {
    const client = makeClient();
    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].serverClose(4107);
    await flush();

    expect(client.getStatus()).toMatchObject({
      protocolMismatch: true,
      lastCloseCode: 4107,
      fatal: false,
    });

    await sleep(40);
    expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2);
  });

  it('客户端被撤销时终止重连并回调 onRevoked', async () => {
    const onRevoked = jest.fn();
    const client = makeClient({ onRevoked });
    await client.connect();
    await flush();
    MockWebSocket.instances[0].open();
    MockWebSocket.instances[0].serverClose(4109);
    await flush();

    expect(onRevoked).toHaveBeenCalledTimes(1);
    expect(client.getStatus()).toMatchObject({ fatal: true });

    await sleep(40);
    expect(MockWebSocket.instances).toHaveLength(1);
  });
});
