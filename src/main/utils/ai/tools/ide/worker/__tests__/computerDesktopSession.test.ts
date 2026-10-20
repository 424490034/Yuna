// info 桌面会话进程内承载测试：控制器形态、关闭语义、监督器超时与内核重建
// info 上游能力包不在主仓依赖树内，故以内核替身驱动传输协议行为

/** 内核替身行为开关（测试驱动） */
const mockCore = {
  /** 收到的入站消息 */
  inbound: [] as Array<{ type: string; id?: string }>,
  /** 能力探测应答模式：ok 正常 / error 报错 / hang 无应答 */
  capabilitiesMode: 'ok' as 'ok' | 'error' | 'hang',
  /** 是否回应关闭 */
  respondClose: true,
  /** 内核实例计数（用于验证重建） */
  instances: 0,
};

/** 内核替身使用的传输通道形状（含出站错误载荷） */
interface MockTransport {
  send: (message: {
    type: string;
    id?: string;
    ok?: boolean;
    capabilities?: unknown;
    error?: { message?: string };
  }) => void;
  onMessage: (handler: (message: { type: string; id?: string }) => void) => () => void;
}

/** 上游桌面内核替身（实现传输协议的最小行为面） */
class MockComputerWorkerCore {
  /** 传输通道 */
  readonly #transport: MockTransport;

  constructor(transport: MockTransport) {
    this.#transport = transport;
    mockCore.instances += 1;
    transport.onMessage((message) => this.handle(message));
  }

  /** 处理入站命令 */
  handle(message: { type: string; id?: string }): void {
    mockCore.inbound.push(message);
    if (message.type === 'ping') {
      this.#transport.send({ type: 'pong', id: message.id });
      return;
    }
    if (message.type === 'capabilities' && mockCore.capabilitiesMode === 'ok') {
      this.#transport.send({
        type: 'capabilities',
        id: message.id,
        ok: true,
        capabilities: { backend: 'test' },
      });
      return;
    }
    if (message.type === 'capabilities' && mockCore.capabilitiesMode === 'error') {
      this.#transport.send({
        type: 'capabilities',
        id: message.id,
        ok: false,
        error: { message: '能力探测失败' },
      });
      return;
    }
    if (message.type === 'close' && mockCore.respondClose) {
      this.#transport.send({ type: 'closed' });
    }
  }
}

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/worker',
  () => ({
    ComputerWorkerCore: MockComputerWorkerCore,
  }),
  { virtual: true },
);

import {
  createDesktopController,
  DESKTOP_CAPABILITIES_TIMEOUT_MS,
  DESKTOP_CLOSE_TIMEOUT_MS,
} from '../computerDesktopSession';

/** 构造合法桌面会话快照（上游四个必填字段齐备） */
function makeSnapshot() {
  return {
    cwd: process.cwd(),
    sessionId: 'session-test',
    captureMaxWidth: 1280,
    captureMaxHeight: 896,
    display: 'all',
    readOnly: true,
  };
}

describe('createDesktopController', () => {
  beforeEach(() => {
    mockCore.inbound = [];
    mockCore.capabilitiesMode = 'ok';
    mockCore.respondClose = true;
    mockCore.instances = 0;
  });

  it('构造后具备控制器三方法', () => {
    const controller = createDesktopController();
    expect(typeof controller.run).toBe('function');
    expect(typeof controller.capabilities).toBe('function');
    expect(typeof controller.close).toBe('function');
  });

  it('关闭后再次调用抛出明确错误', async () => {
    const controller = createDesktopController();
    await controller.close();
    await expect(controller.capabilities(makeSnapshot())).rejects.toThrow(/closed|关闭/i);
  });

  it('重复关闭不抛错', async () => {
    const controller = createDesktopController();
    await controller.close();
    await expect(controller.close()).resolves.toBeUndefined();
  });

  it('关闭后执行脚本同样被拒绝', async () => {
    const controller = createDesktopController();
    await controller.close();
    await expect(controller.run('return 1;', 1000, makeSnapshot())).rejects.toThrow(
      /closed|关闭/i,
    );
  });

  it('首次调用触发启动冒烟自检（ping 往返）', async () => {
    const controller = createDesktopController();
    await controller.capabilities(makeSnapshot());
    const pings = mockCore.inbound.filter((message) => message.type === 'ping');
    expect(pings).toHaveLength(1);
  });

  it('能力探测返回内核上报的能力', async () => {
    const controller = createDesktopController();
    const capabilities = await controller.capabilities(makeSnapshot());
    expect(capabilities).toEqual({ backend: 'test' });
  });

  it('能力探测失败后重建内核（下次调用重新自检）', async () => {
    const controller = createDesktopController();
    mockCore.capabilitiesMode = 'error';
    await expect(controller.capabilities(makeSnapshot())).rejects.toThrow(/能力探测失败/);
    mockCore.capabilitiesMode = 'ok';
    mockCore.inbound = [];
    const capabilities = await controller.capabilities(makeSnapshot());
    expect(capabilities).toEqual({ backend: 'test' });
    expect(mockCore.inbound.filter((message) => message.type === 'ping')).toHaveLength(1);
    expect(mockCore.instances).toBe(2);
  });

  it('能力探测超时按超时错误结算', async () => {
    jest.useFakeTimers();
    try {
      const controller = createDesktopController();
      mockCore.capabilitiesMode = 'hang';
      const pending = controller.capabilities(makeSnapshot());
      const assertion = expect(pending).rejects.toThrow(/超时/);
      await jest.advanceTimersByTimeAsync(DESKTOP_CAPABILITIES_TIMEOUT_MS + 50);
      await assertion;
    } finally {
      jest.useRealTimers();
    }
  });

  it('关闭无响应时按超时收口（不挂起释放路径）', async () => {
    jest.useFakeTimers();
    try {
      const controller = createDesktopController();
      await controller.capabilities(makeSnapshot());
      mockCore.respondClose = false;
      const pending = controller.close();
      const assertion = expect(pending).resolves.toBeUndefined();
      await jest.advanceTimersByTimeAsync(DESKTOP_CLOSE_TIMEOUT_MS + 50);
      await assertion;
    } finally {
      jest.useRealTimers();
    }
  });
});
