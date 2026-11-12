// info 桌面会话承载测试：控制器形态与关闭语义
// info 上游监督器（独立 worker 线程）不在主仓依赖树内，故以内核替身驱动行为

import {
  makeSession,
  makeSnapshot,
  MockComputerSupervisor,
  mockSupervisor,
} from './helpers/computerDesktopSessionMock';

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: MockComputerSupervisor,
  }),
  { virtual: true },
);

import {
  COMPUTER_SESSION_DEFAULT_TIMEOUTS,
  createDesktopController,
} from '../computerDesktopSession';

describe('createDesktopController', () => {
  beforeEach(() => {
    mockSupervisor.instances = 0;
    mockSupervisor.runs = [];
    mockSupervisor.capabilityCalls = 0;
    mockSupervisor.closeCalls = 0;
    mockSupervisor.lastTimeouts = null;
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

  it('关闭后再次调用会按需重建监督器', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    expect(controller.isClosed()).toBe(true);
    await expect(controller.capabilities(makeSnapshot())).resolves.toEqual({ backend: 'test' });
    expect(mockSupervisor.instances).toBe(2);
    expect(controller.isClosed()).toBe(false);
  });

  it('重复关闭只委托一次', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    await controller.close();
    expect(mockSupervisor.closeCalls).toBe(1);
  });

  it('关闭后执行脚本同样会按需重建', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    await expect(controller.run('return 1;', 1000, makeSnapshot())).resolves.toBeDefined();
    expect(mockSupervisor.runs).toHaveLength(1);
    expect(mockSupervisor.instances).toBe(2);
  });

  it('默认超时常量注入监督器启动与关闭预算', () => {
    createDesktopController(makeSession());
    expect(mockSupervisor.lastTimeouts).toEqual({
      startMs: COMPUTER_SESSION_DEFAULT_TIMEOUTS.startMs,
      closeMs: COMPUTER_SESSION_DEFAULT_TIMEOUTS.closeMs,
    });
  });
});
