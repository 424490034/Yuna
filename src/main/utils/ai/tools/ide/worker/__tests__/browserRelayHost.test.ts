// info Relay 宿主生命周期测试：并发单飞、实例接管、端口冲突、版本不匹配与释放清理

import {
  createYunaBrowserRelayHost,
  type BrowserRelayHost,
  type BrowserRelayServerHandle,
} from '../browserRelayHost';
import { UNREACHABLE_RELAY_PROBE, type RelayProbeSnapshot } from '../browserRelayState';

/** 延迟结果 */
interface Deferred<T> {
  /** 结果 Promise */
  promise: Promise<T>;
  /** 完成结果 */
  resolve: (value: T) => void;
}

/** 创建延迟结果 */
function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** 探活替身 */
const probeMock = jest.fn<Promise<RelayProbeSnapshot>, []>();
/** 启动替身 */
const startMock = jest.fn<Promise<BrowserRelayServerHandle>, []>();
/** 停止替身 */
const stopMock = jest.fn();

/** 构造宿主（默认无等待） */
function makeHost(connectWaitMs = 0): BrowserRelayHost {
  return createYunaBrowserRelayHost(
    { probe: probeMock, start: startMock },
    {
      maxAttempts: 3,
      connectWaitMs,
      pollIntervalMs: 0,
      failureCooldownMs: 0,
      sleep: async () => undefined,
      now: () => Date.now(),
    },
  );
}

describe('browserRelayHost', () => {
  beforeEach(() => {
    probeMock.mockReset();
    startMock.mockReset();
    stopMock.mockReset();
    startMock.mockResolvedValue({ stop: stopMock });
  });

  it('并发 ensure 共享同一个单飞 Promise', async () => {
    const deferred = createDeferred<RelayProbeSnapshot>();
    probeMock.mockImplementation(() => deferred.promise);
    const host = makeHost();

    const first = host.ensure();
    const second = host.ensure();
    expect(second).toBe(first);
    expect(probeMock).toHaveBeenCalledTimes(1);

    deferred.resolve({
      reachable: true,
      running: true,
      connected: true,
      relayVersion: '18.18.9',
      extensionVersion: '18.18.9',
    });
    const [a, b] = await Promise.all([first, second]);
    expect(a.status).toBe('ready');
    expect(a.source).toBe('adopted');
    expect(b).toBe(a);
  });

  it('已有实例未连接扩展时直接接管，不重复启动', async () => {
    probeMock.mockResolvedValue({
      reachable: true,
      running: true,
      connected: false,
    });
    const host = makeHost();

    const result = await host.ensure();
    expect(result).toMatchObject({
      running: true,
      connected: false,
      status: 'awaiting-extension',
      source: 'adopted',
      adopted: true,
      attempts: 1,
    });
    expect(startMock).not.toHaveBeenCalled();
  });

  it('relay 与扩展版本不一致时返回明确状态且不自动重装', async () => {
    probeMock.mockResolvedValue({
      reachable: true,
      running: true,
      connected: true,
      relayVersion: '18.18.9',
      extensionVersion: '18.18.8',
    });
    const host = makeHost();

    const result = await host.ensure();
    expect(result).toMatchObject({
      running: true,
      connected: true,
      status: 'version-mismatch',
      versionMismatch: true,
      extensionNeedsReload: true,
      attempts: 1,
    });
    expect(startMock).not.toHaveBeenCalled();
  });

  it('端口占用时区分冲突状态并按上限重试', async () => {
    probeMock.mockResolvedValue(UNREACHABLE_RELAY_PROBE);
    startMock.mockRejectedValue(
      Object.assign(new Error('Failed to start server. Is port 9224 in use?'), {
        code: 'EADDRINUSE',
      }),
    );
    const host = makeHost();

    const result = await host.ensure();
    expect(result).toMatchObject({
      running: false,
      connected: false,
      status: 'port-conflict',
      source: 'none',
      attempts: 3,
      error: 'relay-port-in-use',
    });
    expect(startMock).toHaveBeenCalledTimes(3);
  });

  it('启动异常单独分类并保留错误信息', async () => {
    probeMock.mockResolvedValue(UNREACHABLE_RELAY_PROBE);
    startMock.mockRejectedValue(new Error('relay binary missing'));
    const host = makeHost();

    const result = await host.ensure();
    expect(result).toMatchObject({
      status: 'start-error',
      source: 'none',
      attempts: 3,
      error: 'relay binary missing',
    });
  });

  it('启动成功后等待扩展连接并返回 started 来源', async () => {
    probeMock
      .mockResolvedValueOnce(UNREACHABLE_RELAY_PROBE)
      .mockResolvedValueOnce({ reachable: true, running: true, connected: false })
      .mockResolvedValue({
        reachable: true,
        running: true,
        connected: true,
        relayVersion: '18.18.9',
        extensionVersion: '18.18.9',
      });
    const host = makeHost(1_000);

    const result = await host.ensure();
    expect(result).toMatchObject({
      running: true,
      connected: true,
      status: 'ready',
      source: 'started',
      adopted: false,
      attempts: 1,
    });
  });

  it('启动成功但扩展未连接时返回等待状态', async () => {
    probeMock
      .mockResolvedValueOnce(UNREACHABLE_RELAY_PROBE)
      .mockResolvedValue({ reachable: true, running: true, connected: false });
    const host = makeHost();

    const result = await host.ensure();
    expect(result).toMatchObject({
      running: true,
      connected: false,
      status: 'awaiting-extension',
      source: 'started',
      attempts: 1,
    });
  });

  it('释放后清空状态、停止服务并拒绝再次启动', async () => {
    probeMock
      .mockResolvedValueOnce(UNREACHABLE_RELAY_PROBE)
      .mockResolvedValue({ reachable: true, running: true, connected: false });
    const host = makeHost();
    await host.ensure();

    host.dispose();
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(host.getLastResult()).toBeNull();

    const afterDispose = await host.ensure();
    expect(afterDispose).toMatchObject({
      status: 'start-error',
      error: 'relay-disposed',
    });
    expect(startMock).toHaveBeenCalledTimes(1);
  });
});
