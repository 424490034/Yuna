// info Playwright CDP 桥接控制器测试：连接单飞、断开清理、失败重试与释放取消

import {
  createPlaywrightBridgeController,
  type PlaywrightBridgeController,
} from '../playwrightBridgeController';

/** 测试会话 */
interface FakeSession {
  /** 会话 id */
  id: number;
}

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

describe('playwrightBridgeController', () => {
  /** 连接替身 */
  const connectMock = jest.fn<Promise<FakeSession>, [(session: FakeSession) => void]>();
  /** 释放替身 */
  const releaseMock = jest.fn<Promise<void>, [FakeSession]>();

  beforeEach(() => {
    connectMock.mockReset();
    releaseMock.mockReset();
    releaseMock.mockResolvedValue(undefined);
  });

  /** 创建控制器 */
  function makeController(): PlaywrightBridgeController<FakeSession> {
    return createPlaywrightBridgeController<FakeSession>({
      connect: connectMock,
      release: releaseMock,
    });
  }

  it('并发 ensure 只建立一次连接', async () => {
    const deferred = createDeferred<FakeSession>();
    connectMock.mockImplementation(() => deferred.promise);
    const controller = makeController();

    const first = controller.ensure();
    const second = controller.ensure();
    await Promise.resolve();
    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().status).toBe('connecting');

    deferred.resolve({ id: 1 });
    await expect(first).resolves.toEqual({ id: 1 });
    await expect(second).resolves.toEqual({ id: 1 });
    expect(controller.getSnapshot().status).toBe('connected');
  });

  it('断开后清理会话且不自动重连', async () => {
    connectMock.mockResolvedValueOnce({ id: 1 });
    const controller = makeController();
    await controller.ensure();

    const session = controller.getSession();
    expect(session).not.toBeNull();
    controller.markDisconnected(session as FakeSession);

    expect(controller.getSnapshot().status).toBe('disconnected');
    expect(controller.getSession()).toBeNull();
    expect(releaseMock).toHaveBeenCalledWith({ id: 1 });
    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it('断开后再次 ensure 可按需重建', async () => {
    connectMock.mockResolvedValueOnce({ id: 1 }).mockResolvedValueOnce({ id: 2 });
    const controller = makeController();

    await controller.ensure();
    controller.markDisconnected(controller.getSession() as FakeSession);
    await expect(controller.ensure()).resolves.toEqual({ id: 2 });
    expect(connectMock).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().status).toBe('connected');
  });

  it('重置后释放当前连接并允许按需重建', async () => {
    connectMock.mockResolvedValueOnce({ id: 1 }).mockResolvedValueOnce({ id: 2 });
    const controller = makeController();

    await controller.ensure();
    await controller.reset();
    expect(controller.getSnapshot().status).toBe('idle');
    expect(controller.getSession()).toBeNull();
    expect(releaseMock).toHaveBeenCalledWith({ id: 1 });

    await expect(controller.ensure()).resolves.toEqual({ id: 2 });
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it('连接失败记录状态，后续可重试', async () => {
    connectMock.mockRejectedValueOnce(new Error('cdp-unreachable')).mockResolvedValueOnce({ id: 3 });
    const controller = makeController();

    await expect(controller.ensure()).rejects.toThrow('cdp-unreachable');
    expect(controller.getSnapshot()).toMatchObject({
      status: 'failed',
      error: 'cdp-unreachable',
    });

    await expect(controller.ensure()).resolves.toEqual({ id: 3 });
    expect(controller.getSnapshot().status).toBe('connected');
  });

  it('释放时取消迟到的连接并清理', async () => {
    const deferred = createDeferred<FakeSession>();
    connectMock.mockImplementation(() => deferred.promise);
    const controller = makeController();

    const pending = controller.ensure();
    await controller.dispose();
    deferred.resolve({ id: 9 });

    await expect(pending).rejects.toThrow('playwright-bridge-cancelled');
    expect(releaseMock).toHaveBeenCalledWith({ id: 9 });
    expect(controller.getSnapshot().status).toBe('disposed');
    await expect(controller.ensure()).rejects.toThrow('playwright-bridge-disposed');
  });
});
