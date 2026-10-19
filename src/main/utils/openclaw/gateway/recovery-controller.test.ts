import { GatewayRecoveryController } from './recovery-controller';

type ControllerOptions = {
  isExternallyManaged: () => boolean;
  isCompactionActive?: () => boolean;
  requestDeadlineProbe: jest.Mock<Promise<void>, []>;
  requestOwnedProcessEscalation: jest.Mock<void | Promise<void>, [string]>;
  requestExternalTransportReconnect: jest.Mock<void | Promise<void>, [string]>;
  now?: () => number;
};

/** 构造受测控制器与回调桩 */
function createController(overrides: Partial<ControllerOptions> = {}): {
  controller: GatewayRecoveryController;
  options: ControllerOptions;
} {
  const options: ControllerOptions = {
    isExternallyManaged: jest.fn(() => false),
    requestDeadlineProbe: jest.fn(async () => undefined),
    requestOwnedProcessEscalation: jest.fn(),
    requestExternalTransportReconnect: jest.fn(),
    ...overrides,
  };
  return { controller: new GatewayRecoveryController(options), options };
}

/** 等待微任务队列排空（fake timers 下不能使用真实 setTimeout） */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('GatewayRecoveryController', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('start 后进入 healthy 并安排 deadline（90s 预算）', () => {
    const { controller } = createController();
    controller.start();
    const snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe('healthy');
    expect(snapshot.deadlineAt).toBeDefined();
    expect(snapshot.lastAliveAt).toBeDefined();
    expect(snapshot.deadlineAt! - snapshot.lastAliveAt!).toBe(90_000);
  });

  it('deadline 到期后验证探针成功则重置存活', async () => {
    const { controller, options } = createController();
    controller.start();
    jest.advanceTimersByTime(89_999);
    await flush();
    expect(options.requestDeadlineProbe).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2);
    await flush();
    expect(options.requestDeadlineProbe).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().lastDeadlineProbeResult).toBe('succeeded');
    expect(controller.getSnapshot().state).toBe('healthy');
  });

  it('验证探针超时失败且自有进程时触发升级重启', async () => {
    const { controller, options } = createController({
      requestDeadlineProbe: jest.fn(async () => {
        throw new Error('RPC timeout: system-presence');
      }),
    });
    controller.start();
    jest.advanceTimersByTime(90_001);
    await flush();
    expect(controller.getSnapshot().state).toBe('restart-executing');
    expect(options.requestOwnedProcessEscalation).toHaveBeenCalledWith('deadline-probe-timeout');
  });

  it('验证探针失败且外部托管时只重连传输层', async () => {
    const { controller, options } = createController({
      isExternallyManaged: jest.fn(() => true),
      requestDeadlineProbe: jest.fn(async () => {
        throw new Error('connection refused');
      }),
    });
    controller.start();
    jest.advanceTimersByTime(90_001);
    await flush();
    expect(controller.getSnapshot().state).toBe('external-unavailable');
    expect(options.requestExternalTransportReconnect).toHaveBeenCalledWith('deadline-probe-failed');
  });

  it('压缩进行中失败时推迟升级，恢复后继续', async () => {
    let compactionActive = true;
    const { controller, options } = createController({
      isCompactionActive: () => compactionActive,
      requestDeadlineProbe: jest.fn(async () => {
        throw new Error('timed out');
      }),
    });
    controller.start();
    jest.advanceTimersByTime(90_001);
    await flush();
    expect(controller.getSnapshot().state).toBe('restart-pending');
    expect(options.requestOwnedProcessEscalation).not.toHaveBeenCalled();

    compactionActive = false;
    controller.resumeDeferredEscalation();
    expect(controller.getSnapshot().state).toBe('restart-executing');
    expect(options.requestOwnedProcessEscalation).toHaveBeenCalledTimes(1);
  });

  it('stop 后取消 deadline 且不再触发探测', async () => {
    const { controller, options } = createController();
    controller.start();
    controller.stop();
    jest.advanceTimersByTime(90_001);
    await flush();
    expect(options.requestDeadlineProbe).not.toHaveBeenCalled();
    expect(controller.getSnapshot().state).toBe('healthy');
  });

  it('deadline 前存活信号重置状态机（generation 递增使旧定时器失效）', async () => {
    const { controller, options } = createController();
    controller.start();
    jest.advanceTimersByTime(50_000);
    controller.recordAlive();
    jest.advanceTimersByTime(50_000);
    await flush();
    expect(options.requestDeadlineProbe).not.toHaveBeenCalled();
  });
});
