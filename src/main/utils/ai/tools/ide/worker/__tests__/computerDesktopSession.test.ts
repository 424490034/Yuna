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

import { createDesktopController } from '../computerDesktopSession';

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
