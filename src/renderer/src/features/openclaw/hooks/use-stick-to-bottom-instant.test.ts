import { renderHook, act } from '@testing-library/react';
import {
  useStickToBottomInstant,
  ESCAPE_FROM_LOCK_OFFSET_PX,
} from './use-stick-to-bottom-instant';

// 模拟 use-stick-to-bottom 库
const mockScrollToBottom = jest.fn();
const mockStopScroll = jest.fn();
let mockContentRef: jest.Mock;
let mockScrollRef: { current: HTMLElement | null };

jest.mock('use-stick-to-bottom', () => ({
  useStickToBottom: jest.fn(),
}));

import { useStickToBottom } from 'use-stick-to-bottom';

describe('useStickToBottomInstant', () => {
  let resizeObserverCallback: ResizeObserverCallback | null;
  let mockObserve: jest.Mock;
  let mockDisconnect: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    resizeObserverCallback = null;
    mockObserve = jest.fn();
    mockDisconnect = jest.fn();

    // 模拟 ResizeObserver，捕获回调以便手动触发
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).ResizeObserver = jest.fn((callback: ResizeObserverCallback) => {
      resizeObserverCallback = callback;
      return {
        observe: mockObserve,
        disconnect: mockDisconnect,
        unobserve: jest.fn(),
      };
    });

    // 设置默认 mock 返回值
    mockContentRef = jest.fn();
    mockScrollRef = { current: null };

    (useStickToBottom as jest.Mock).mockReturnValue({
      contentRef: mockContentRef,
      scrollRef: mockScrollRef,
      scrollToBottom: mockScrollToBottom,
      stopScroll: mockStopScroll,
      isAtBottom: true,
      isNearBottom: true,
      escapedFromLock: false,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      state: {} as any,
    });
  });

  it('ESCAPE_FROM_LOCK_OFFSET_PX 值为 70', () => {
    expect(ESCAPE_FROM_LOCK_OFFSET_PX).toBe(70);
  });

  it('pinToBottom 在 active=true 时正确滚动到底部', () => {
    // 准备模拟的滚动元素，距离底部 < 70px
    const scrollElement = document.createElement('div');
    Object.defineProperties(scrollElement, {
      scrollHeight: { value: 500, writable: true, configurable: true },
      clientHeight: { value: 200, writable: true, configurable: true },
    });
    scrollElement.scrollTop = 280; // 距离底部 = 500 - 280 - 200 = 20px (< 70px)
    mockScrollRef.current = scrollElement;

    const { result } = renderHook(() => useStickToBottomInstant('test', true));

    // 注册模拟的 content 元素，触发 ResizeObserver 创建
    const contentElement = document.createElement('div');
    act(() => {
      result.current.contentRef(contentElement);
    });

    // 确保 ResizeObserver 回调已被捕获
    expect(resizeObserverCallback).not.toBeNull();

    // 触发 ResizeObserver 回调，调用 pinToBottom
    act(() => {
      resizeObserverCallback!([], {} as ResizeObserver);
    });

    // 验证滚动位置被设置为 scrollHeight（固定到底部）
    expect(scrollElement.scrollTop).toBe(500);
  });

  it('用户滚动超过 70px 时逃逸锁定', () => {
    // 准备模拟的滚动元素，初始距离底部 < 70px
    const scrollElement = document.createElement('div');
    Object.defineProperties(scrollElement, {
      scrollHeight: { value: 500, writable: true, configurable: true },
      clientHeight: { value: 200, writable: true, configurable: true },
    });
    scrollElement.scrollTop = 280; // 距离底部 = 20px (< 70px)
    mockScrollRef.current = scrollElement;

    const { result } = renderHook(() => useStickToBottomInstant('test', true));

    // 注册 content 元素
    const contentElement = document.createElement('div');
    act(() => {
      result.current.contentRef(contentElement);
    });

    // 模拟用户手动向上滚动，使距离底部 > 70px
    scrollElement.scrollTop = 100; // 距离底部 = 500 - 100 - 200 = 200px (> 70px)

    // 触发 ResizeObserver 回调
    act(() => {
      resizeObserverCallback!([], {} as ResizeObserver);
    });

    // 验证 scrollTop 没有被改变（逃逸锁定）
    expect(scrollElement.scrollTop).toBe(100);
  });
});