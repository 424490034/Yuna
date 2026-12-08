import { renderHook, act } from '@testing-library/react';
import { useChatScroll, AT_BOTTOM_THRESHOLD_PX } from './use-chat-scroll';

// 模拟 IDE 偏好 hook：测试按用例切换「会话自动滚动」开关
const mockAutoScrollEnabledRef = { current: true };
jest.mock('../../../../packages/ide/src/features/yuna/hooks/useChatAutoScrollEnabled', () => ({
  useChatAutoScrollEnabled: () => mockAutoScrollEnabledRef.current,
}));

/**
 * 同步 requestAnimationFrame 测试替身：
 * 回调队列由测试手动冲刷，初始定位（双 rAF）在 setup 内同步完成。
 */
let rafQueue: Array<(time: number) => void> = [];
let originalRaf: typeof requestAnimationFrame;

function flushRaf() {
  // 冲刷期间可能排入新帧，循环至队列清空
  while (rafQueue.length > 0) {
    const queue = rafQueue;
    rafQueue = [];
    for (const callback of queue) callback(performance.now());
  }
}

beforeAll(() => {
  originalRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = ((callback: (time: number) => void) => {
    rafQueue.push(callback);
    return rafQueue.length;
  }) as typeof requestAnimationFrame;
});

afterAll(() => {
  globalThis.requestAnimationFrame = originalRaf;
});

describe('useChatScroll', () => {
  let resizeObserverCallback: ResizeObserverCallback | null;
  let mockObserve: jest.Mock;
  let mockDisconnect: jest.Mock;

  type TestElement = HTMLDivElement;

  function createScrollElement(overrides?: {
    scrollHeight?: number;
    clientHeight?: number;
    scrollTop?: number;
  }) {
    const el = document.createElement('div') as TestElement;
    let scrollHeight = overrides?.scrollHeight ?? 500;
    let clientHeight = overrides?.clientHeight ?? 200;
    Object.defineProperties(el, {
      scrollHeight: {
        get: () => scrollHeight,
        set: (value: number) => { scrollHeight = value; },
        configurable: true,
      },
      clientHeight: {
        get: () => clientHeight,
        set: (value: number) => { clientHeight = value; },
        configurable: true,
      },
    });
    if (overrides?.scrollTop !== undefined) el.scrollTop = overrides.scrollTop;
    return el;
  }

  function fireScroll(el: TestElement) {
    act(() => {
      el.dispatchEvent(new Event('scroll'));
    });
  }

  /** 模拟内容尺寸变化：同步更新 scrollHeight 保持钳制数学一致 */
  function fireResize(el: TestElement, newHeight: number) {
    (el as unknown as { scrollHeight: number }).scrollHeight = newHeight;
    act(() => {
      resizeObserverCallback!(
        [{ contentRect: { height: newHeight } } as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    });
  }

  /** 挂载并完成初始定位（冲刷定位 rAF 链） */
  function setup(overrides?: {
    scrollHeight?: number;
    clientHeight?: number;
    scrollTop?: number;
    active?: boolean;
    sessionKey?: string;
  }) {
    const scrollElement = createScrollElement(overrides);
    const rendered = renderHook(
      ({ sessionKey, active }) => useChatScroll(sessionKey, active),
      { initialProps: { sessionKey: overrides?.sessionKey ?? 's1', active: overrides?.active ?? true } },
    );
    const { result } = rendered;
    act(() => result.current.scrollRef(scrollElement));
    act(() => result.current.contentRef(document.createElement('div')));
    // 真实 ResizeObserver 在 observe() 时会立即回调一次当前尺寸（基线），
    // 与初始定位 rAF 链同帧发生；这里同步复现该时序
    const initialHeight = overrides?.scrollHeight ?? 500;
    act(() => {
      resizeObserverCallback!(
        [{ contentRect: { height: initialHeight } } as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    });
    act(() => { flushRaf(); });
    return { scrollElement, result, rerender: rendered.rerender, unmount: rendered.unmount };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockAutoScrollEnabledRef.current = true;
    resizeObserverCallback = null;
    mockObserve = jest.fn();
    mockDisconnect = jest.fn();

    // jsdom 无 ResizeObserver，模拟并捕获回调以便手动触发
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = jest.fn(
      (callback: ResizeObserverCallback) => {
        resizeObserverCallback = callback;
        return { observe: mockObserve, disconnect: mockDisconnect, unobserve: jest.fn() };
      },
    );
  });

  it('AT_BOTTOM_THRESHOLD_PX 值为 70（与旧口径一致）', () => {
    expect(AT_BOTTOM_THRESHOLD_PX).toBe(70);
  });

  it('挂载即定位到底部（钳回 max scrollTop）', () => {
    // scrollHeight 500 - clientHeight 200 = max 300
    const { scrollElement } = setup({ scrollTop: 0 });
    expect(scrollElement.scrollTop).toBe(300);
    expect(mockObserve).toHaveBeenCalledTimes(1);
  });

  it('follow + active 时内容增高钉底', () => {
    const { scrollElement } = setup({ scrollTop: 280 });
    fireResize(scrollElement, 600);
    // 钉底写入 600 被钳回 max = 600 - 200 = 400
    expect(scrollElement.scrollTop).toBe(400);
  });

  it('active=false 时内容增高不钉底', () => {
    const { scrollElement } = setup({ scrollTop: 280, active: false });
    // 挂载初始定位已钉底到 max=300；active=false 后内容增高不再跟随
    expect(scrollElement.scrollTop).toBe(300);
    fireResize(scrollElement, 600);
    expect(scrollElement.scrollTop).toBe(300);
  });

  it('follow=false（用户上滚释放）时内容增高不钉底', () => {
    const { scrollElement } = setup({ scrollTop: 280 });
    // 用户上滚到距底 500-100-200=200 > 70 → 释放
    scrollElement.scrollTop = 100;
    fireScroll(scrollElement);
    fireResize(scrollElement, 600);
    expect(scrollElement.scrollTop).toBe(100);
  });

  it('负向 resize（内容缩小）不带动滚动条也不重新上锁', () => {
    const { scrollElement } = setup({ scrollTop: 280 });
    expect(scrollElement.scrollTop).toBe(300); // 初始定位钉底
    // 内容缩小：滚动条不动
    fireResize(scrollElement, 400);
    expect(scrollElement.scrollTop).toBe(300);
    // 内容恢复增高：跟随后钉底到新 max
    fireResize(scrollElement, 500);
    expect(scrollElement.scrollTop).toBe(300);
  });

  it('程序钉底写入被钳制后的 scroll 事件不误判为用户上滚', () => {
    // 内容远超视口：初始定位写入 scrollHeight 会被钳回 max scrollTop
    const { scrollElement } = setup({ scrollHeight: 1000, clientHeight: 200, scrollTop: 0 });
    expect(scrollElement.scrollTop).toBe(800);
    // 定位后内容继续增高仍应钉底（证明 follow 未被定位误释放）
    fireResize(scrollElement, 1200);
    expect(scrollElement.scrollTop).toBe(1000); // 1200 - 200
  });

  it('下滚到距底 70px 内重新跟随', () => {
    const { scrollElement, result } = setup({ scrollHeight: 1000, clientHeight: 200, scrollTop: 100 });
    // 上滚释放
    scrollElement.scrollTop = 50;
    fireScroll(scrollElement);
    expect(result.current.isAtBottom).toBe(false);

    // 下滚进入 70px 粘滞区：距底 1000-750-200=50 < 70
    scrollElement.scrollTop = 750;
    fireScroll(scrollElement);
    expect(result.current.isAtBottom).toBe(true);

    // 重新跟随后内容增高应钉底
    fireResize(scrollElement, 1200);
    expect(scrollElement.scrollTop).toBe(1000);
  });

  it('下滚但未进入 70px 粘滞区不重新跟随', () => {
    const { scrollElement, result } = setup({ scrollHeight: 1000, clientHeight: 200, scrollTop: 100 });
    scrollElement.scrollTop = 50;
    fireScroll(scrollElement);
    // 下滚但距底 1000-300-200=500 > 70
    scrollElement.scrollTop = 300;
    fireScroll(scrollElement);
    expect(result.current.isAtBottom).toBe(false);
  });

  it('resetKey 变化时即时定位到底部并重置跟随态', () => {
    const { scrollElement, result, rerender } = setup({ scrollTop: 0, active: false, sessionKey: 's1' });
    // 用户释放跟随
    scrollElement.scrollTop = 100;
    fireScroll(scrollElement);

    // 切换会话 → 即使 active=false 也应定位到底部并恢复跟随
    rerender({ sessionKey: 's2', active: false });
    act(() => { flushRaf(); });
    expect(scrollElement.scrollTop).toBe(300); // 钳回 max
    expect(result.current.isAtBottom).toBe(true);

    // active 打开后内容增高钉底
    rerender({ sessionKey: 's2', active: true });
    fireResize(scrollElement, 600);
    expect(scrollElement.scrollTop).toBe(400);
  });

  it('scrollToBottom 默认在未跟随时不执行，ignoreFollowLock 强制执行并恢复跟随', () => {
    const { scrollElement, result, rerender } = setup({ scrollTop: 100, active: false });
    // 用户上滚释放
    scrollElement.scrollTop = 50;
    fireScroll(scrollElement);

    // 默认：不执行
    result.current.scrollToBottom();
    expect(scrollElement.scrollTop).toBe(50);

    // 按钮语义：强制到底 + 恢复跟随（钳回 max = 300）
    result.current.scrollToBottom({ ignoreFollowLock: true });
    expect(scrollElement.scrollTop).toBe(300);

    // 恢复跟随后内容增高钉底
    rerender({ sessionKey: 's1', active: true });
    fireResize(scrollElement, 600);
    expect(scrollElement.scrollTop).toBe(400);
  });

  it('卸载时断开 ResizeObserver 且 scroll 监听不再触发回调', () => {
    const { scrollElement, unmount } = setup({ scrollTop: 280 });
    unmount();
    expect(mockDisconnect).toHaveBeenCalled();
    // 卸载后滚动不抛错（监听已移除）
    scrollElement.scrollTop = 100;
    expect(() => fireScroll(scrollElement)).not.toThrow();
  });

  it('重新注册 contentRef 断开旧观察器并以新基线判定', () => {
    const { scrollElement, result } = setup({ scrollTop: 280 });
    expect(mockDisconnect).not.toHaveBeenCalled(); // 首次注册无旧观察器
    act(() => result.current.contentRef(document.createElement('div')));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    // 新观察器基线：首个回调视为初始增高，follow+active 仍钉底
    fireResize(scrollElement, 600);
    expect(scrollElement.scrollTop).toBe(400);
    expect(result.current.isAtBottom).toBe(true);
  });

  describe('IDE 偏好「会话自动滚动」关闭时', () => {
    it('挂载不做初始定位，内容增高不自动钉底', () => {
      mockAutoScrollEnabledRef.current = false;
      const { scrollElement } = setup({ scrollTop: 100 });
      // 初始定位被跳过
      expect(scrollElement.scrollTop).toBe(100);
      fireResize(scrollElement, 600);
      expect(scrollElement.scrollTop).toBe(100);
    });

    it('用户下滚到粘滞区不自动恢复跟随', () => {
      mockAutoScrollEnabledRef.current = false;
      const { scrollElement, result } = setup({ scrollHeight: 1000, clientHeight: 200, scrollTop: 100 });
      // 上滚释放
      scrollElement.scrollTop = 50;
      fireScroll(scrollElement);
      expect(result.current.isAtBottom).toBe(false);
      // 下滚进入粘滞区（距底 50 < 70）：isAtBottom 反映物理位置为 true，
      // 但偏好关闭不恢复跟随
      scrollElement.scrollTop = 750;
      fireScroll(scrollElement);
      expect(result.current.isAtBottom).toBe(true);
      // 内容增高不自动钉底，视口物理上离开底部 → isAtBottom 变 false
      fireResize(scrollElement, 1200);
      expect(scrollElement.scrollTop).toBe(750);
      expect(result.current.isAtBottom).toBe(false);
    });

    it('回到底部按钮（ignoreFollowLock）与发送后滚动仍可用', () => {
      mockAutoScrollEnabledRef.current = false;
      const { scrollElement, result } = setup({ scrollTop: 100 });
      // 用户上滚
      scrollElement.scrollTop = 50;
      fireScroll(scrollElement);
      // 手动强制到底仍执行（钳回 max = 300）
      result.current.scrollToBottom({ ignoreFollowLock: true });
      expect(scrollElement.scrollTop).toBe(300);
    });
  });
});
