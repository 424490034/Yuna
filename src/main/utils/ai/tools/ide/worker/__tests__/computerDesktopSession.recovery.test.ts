// info 桌面会话恢复测试：崩溃重建上限、重建单飞与统一超时回落
// info 上游监督器不在主仓依赖树内，故以内核替身驱动行为

import {
  makeSession,
  makeSnapshot,
  MockComputerSupervisor,
  mockSupervisor,
} from './helpers/computerDesktopSessionMock';
import { FakeBunWorker, installFakeWorkerRuntime } from './helpers/computerWorkerHarness';

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: MockComputerSupervisor,
  }),
  { virtual: true },
);

import {
  createDesktopController,
  type DesktopSessionSupervisor,
  type DesktopSessionSupervisorFactory,
} from '../computerDesktopSession';

/** 让出事件循环，等待重建微任务与关闭完成 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** 触发当前代次 worker 异常退出 */
function crashCurrentWorker(): void {
  const spawn = mockSupervisor.lastCreateWorker;
  if (typeof spawn !== 'function') {
    throw new Error('未登记 worker 工厂');
  }
  spawn();
  const worker = FakeBunWorker.instances.at(-1);
  if (!worker) {
    throw new Error('未创建 worker 实例');
  }
  worker.emit('error', new Error('线程崩溃'));
}

/** 永不返回的监督器（驱动超时用例） */
const hangingSupervisor: DesktopSessionSupervisor = {
  run: () => new Promise<unknown>(() => undefined),
  capabilities: () => new Promise<unknown>(() => undefined),
  close: () => new Promise<void>(() => undefined),
};

describe('桌面会话恢复', () => {
  /** 还原 Fake Worker 运行时 */
  let restoreWorkerRuntime: () => void = () => undefined;

  beforeEach(() => {
    mockSupervisor.instances = 0;
    mockSupervisor.runs = [];
    mockSupervisor.capabilityCalls = 0;
    mockSupervisor.closeCalls = 0;
    mockSupervisor.lastCreateWorker = null;
    mockSupervisor.lastTimeouts = null;
    FakeBunWorker.instances = [];
    restoreWorkerRuntime = installFakeWorkerRuntime();
  });

  afterEach(() => {
    restoreWorkerRuntime();
  });

  it('关闭后并发调用只重建一次，重建窗口内返回重启状态', async () => {
    const controller = createDesktopController(makeSession());
    await controller.close();
    const first = controller.capabilities(makeSnapshot());
    const second = controller.capabilities(makeSnapshot());
    await expect(second).rejects.toThrow(/正在重启/);
    await expect(first).resolves.toEqual({ backend: 'test' });
    expect(mockSupervisor.instances).toBe(2);
  });

  it('异常退出按上限重建，超过上限给出可读失败原因', async () => {
    const controller = createDesktopController(makeSession(), { maxRestarts: 2 });
    expect(mockSupervisor.instances).toBe(1);

    crashCurrentWorker();
    await flush();
    expect(mockSupervisor.instances).toBe(2);

    crashCurrentWorker();
    await flush();
    expect(mockSupervisor.instances).toBe(3);

    crashCurrentWorker();
    await flush();
    expect(mockSupervisor.instances).toBe(3);

    await expect(controller.capabilities(makeSnapshot())).rejects.toThrow(
      /连续异常退出 3 次.*自动重启上限 2 次/,
    );
  });

  it('重建失败后下一次调用可重试', async () => {
    let calls = 0;
    let failRebuild = false;
    const factory: DesktopSessionSupervisorFactory = () => {
      calls += 1;
      if (failRebuild) {
        throw new Error('工厂不可用');
      }
      return {
        run: async () => ({ ok: true }),
        capabilities: async () => ({ backend: 'retry' }),
        close: async () => undefined,
      };
    };
    const controller = createDesktopController(makeSession(), { supervisorFactory: factory });
    await controller.close();
    failRebuild = true;
    await expect(controller.capabilities(makeSnapshot())).rejects.toThrow(/工厂不可用/);
    failRebuild = false;
    await expect(controller.capabilities(makeSnapshot())).resolves.toEqual({
      backend: 'retry',
    });
    expect(calls).toBe(3);
  });

  it('能力读取超时返回可读错误', async () => {
    const controller = createDesktopController(makeSession(), {
      supervisorFactory: () => hangingSupervisor,
      timeouts: { capabilitiesMs: 20 },
    });
    await expect(controller.capabilities(makeSnapshot())).rejects.toThrow(/读取桌面能力超时/);
  });

  it('脚本执行超时返回可读错误', async () => {
    const controller = createDesktopController(makeSession(), {
      supervisorFactory: () => hangingSupervisor,
      timeouts: { runGraceMs: 20 },
    });
    await expect(controller.run('return 1;', 10, makeSnapshot())).rejects.toThrow(
      /桌面脚本执行超时/,
    );
  });

  it('关闭超时也不阻塞退出', async () => {
    const controller = createDesktopController(makeSession(), {
      supervisorFactory: () => hangingSupervisor,
      timeouts: { closeMs: 20 },
    });
    await expect(controller.close()).resolves.toBeUndefined();
    expect(controller.isClosed()).toBe(true);
  });

  it('启动与关闭超时预算注入监督器工厂', () => {
    const captured: Array<{ startMs: number; closeMs: number }> = [];
    createDesktopController(makeSession(), {
      supervisorFactory: (_session, _createWorker, timeouts) => {
        captured.push(timeouts);
        return hangingSupervisor;
      },
      timeouts: { startMs: 1234, closeMs: 5678 },
    });
    expect(captured).toEqual([{ startMs: 1234, closeMs: 5678 }]);
  });
});
