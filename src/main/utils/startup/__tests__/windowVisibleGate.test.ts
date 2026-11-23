/**
 * 窗口可见闸门单测：覆盖已可见、show 事件与超时兜底。
 */
import {
  waitForWindowVisible,
  WINDOW_VISIBLE_TIMEOUT_MS,
  type WindowVisibilitySource,
} from '../windowVisibleGate';

/** 构造窗口可见性桩 */
const createWindowStub = (options: { visible: boolean }): {
  source: WindowVisibilitySource;
  emitShow: () => void;
  listenerCount: () => number;
} => {
  /** 当前 show 监听器 */
  let listener: (() => void) | null = null;
  const source: WindowVisibilitySource = {
    isVisible: () => options.visible,
    once: (event, handler) => {
      if (event === 'show') {
        listener = handler;
      }
    },
    removeListener: (event, handler) => {
      if (event === 'show' && listener === handler) {
        listener = null;
      }
    },
  };
  return {
    source,
    emitShow: () => {
      listener?.();
    },
    listenerCount: () => (listener ? 1 : 0),
  };
};

describe('waitForWindowVisible 窗口可见闸门', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('窗口已可见时立即放行', async () => {
    const stub = createWindowStub({ visible: true });
    await expect(waitForWindowVisible(stub.source)).resolves.toBeUndefined();
    expect(stub.listenerCount()).toBe(0);
  });

  it('等待 show 事件后放行并移除监听', async () => {
    const stub = createWindowStub({ visible: false });
    /** 等待闸门结果 */
    const gate = waitForWindowVisible(stub.source, 10_000);
    expect(stub.listenerCount()).toBe(1);
    stub.emitShow();
    await expect(gate).resolves.toBeUndefined();
    expect(stub.listenerCount()).toBe(0);
  });

  it('超时兜底放行并清理监听', async () => {
    jest.useFakeTimers();
    const stub = createWindowStub({ visible: false });
    /** 等待闸门结果 */
    const gate = waitForWindowVisible(stub.source);
    expect(stub.listenerCount()).toBe(1);
    jest.advanceTimersByTime(WINDOW_VISIBLE_TIMEOUT_MS);
    await expect(gate).resolves.toBeUndefined();
    expect(stub.listenerCount()).toBe(0);
  });
});
