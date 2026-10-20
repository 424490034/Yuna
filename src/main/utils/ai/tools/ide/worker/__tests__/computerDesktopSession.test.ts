// info 桌面会话承载测试：控制器形态、关闭语义与上游监督器委托
// info 上游监督器（独立 worker 进程）不在主仓依赖树内，故以内核替身驱动行为

/** 监督器替身行为开关（测试驱动） */
const mockSupervisor = {
  /** 实例计数 */
  instances: 0,
  /** run 调用记录 */
  runs: [] as Array<{ code: string; timeoutMs: number }>,
  /** capabilities 调用次数 */
  capabilityCalls: 0,
  /** close 调用次数 */
  closeCalls: 0,
};

/** 上游监督器替身（实现控制器最小行为面） */
class MockComputerSupervisor {
  constructor(
    readonly session: unknown,
    readonly createWorker?: unknown,
    readonly timeouts?: unknown,
    readonly callSessionTool?: unknown,
  ) {
    mockSupervisor.instances += 1;
  }

  /** 执行脚本 */
  async run(code: string, timeoutMs: number): Promise<unknown> {
    mockSupervisor.runs.push({ code, timeoutMs });
    return { displays: [], returnValue: 1, screenshots: [] };
  }

  /** 读取能力 */
  async capabilities(): Promise<unknown> {
    mockSupervisor.capabilityCalls += 1;
    return { backend: 'test' };
  }

  /** 关闭会话 */
  async close(): Promise<void> {
    mockSupervisor.closeCalls += 1;
  }
}

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: MockComputerSupervisor,
  }),
  { virtual: true },
);

import { createDesktopController } from '../computerDesktopSession';
import type { CapabilityToolSession } from '../capabilityToolTypes';

/** 构造最小能力会话（单测用） */
function makeSession(): CapabilityToolSession {
  return {
    cwd: process.cwd(),
    hasUI: false,
    settings: {},
    getSessionFile: () => null,
    getSessionSpawns: () => null,
    getSessionId: () => 'session-test',
  };
}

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
    mockSupervisor.instances = 0;
    mockSupervisor.runs = [];
    mockSupervisor.capabilityCalls = 0;
    mockSupervisor.closeCalls = 0;
  });

  it('构造后具备控制器三方法', () => {
    const controller = createDesktopController(makeSession());
    expect(typeof controller.run).toBe('function');
    expect(typeof controller.capabilities).toBe('function');
    expect(typeof controller.close).toBe('function');
  });

  it('能力探测委托给上游监督器', async () => {
    const controller = createDesktopController(makeSession());
    await expect(controller.capabilities(makeSnapshot())).resolves.toEqual({ backend: 'test' });
    expect(mockSupervisor.capabilityCalls).toBe(1);
  });

  it('脚本执行委托给上游监督器（超时预算透传）', async () => {
    const controller = createDesktopController(makeSession());
    await controller.run('return 1;', 1234, makeSnapshot());
    expect(mockSupervisor.runs).toEqual([{ code: 'return 1;', timeoutMs: 1234 }]);
  });

  it('关闭后再次调用抛出明确错误', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    await expect(controller.capabilities(makeSnapshot())).rejects.toThrow(/closed|关闭/i);
  });

  it('重复关闭只委托一次', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    await controller.close();
    expect(mockSupervisor.closeCalls).toBe(1);
  });

  it('关闭后执行脚本同样被拒绝', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    await expect(controller.run('return 1;', 1000, makeSnapshot())).rejects.toThrow(
      /closed|关闭/i,
    );
  });
});
