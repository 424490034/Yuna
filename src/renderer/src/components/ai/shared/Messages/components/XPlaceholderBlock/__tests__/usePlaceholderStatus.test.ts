// info usePlaceholderStatus hook 测试 - 验证状态自动转换逻辑
import { renderHook, act } from '@testing-library/react';
import { usePlaceholderStatus } from '../usePlaceholderStatus';

// info 使用 jest fake timers 控制时间
describe('usePlaceholderStatus', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // info 测试 1: 非流式时返回 null
  it('非流式时返回 null', () => {
    const { result } = renderHook(() => usePlaceholderStatus(false, false));
    expect(result.current).toBeNull();
  });

  // info 测试 2: 有内容时返回 null
  it('有内容时返回 null', () => {
    const { result } = renderHook(() => usePlaceholderStatus(true, true));
    expect(result.current).toBeNull();
  });

  // info 测试 3: 流式开始且无内容时返回 connecting
  it('流式开始且无内容时返回 connecting', () => {
    const { result } = renderHook(() => usePlaceholderStatus(true, false));
    // info 初始状态应为 connecting
    expect(result.current).toBe('connecting');
  });

  // info 测试 4: 2秒后从 connecting 转换为 thinking
  it('2秒后从 connecting 转换为 thinking', () => {
    const { result } = renderHook(() => usePlaceholderStatus(true, false));
    // info 初始状态为 connecting
    expect(result.current).toBe('connecting');

    // info 快进 2 秒
    act(() => {
      jest.advanceTimersByTime(2000);
    });

    // info 2 秒后应转换为 thinking
    expect(result.current).toBe('thinking');
  });

  // info 测试 5: 流式结束后返回 null
  it('流式结束后返回 null', () => {
    const { result, rerender } = renderHook(
      ({ isStreaming, hasContent }) => usePlaceholderStatus(isStreaming, hasContent),
      { initialProps: { isStreaming: true, hasContent: false } },
    );

    // info 初始为 connecting
    expect(result.current).toBe('connecting');

    // info 流式结束，有内容
    rerender({ isStreaming: false, hasContent: true });
    expect(result.current).toBeNull();
  });

  // info 测试 6: 有内容后即使流式中也返回 null
  it('有内容后即使流式中也返回 null', () => {
    const { result, rerender } = renderHook(
      ({ isStreaming, hasContent }) => usePlaceholderStatus(isStreaming, hasContent),
      { initialProps: { isStreaming: true, hasContent: false } },
    );

    // info 初始为 connecting
    expect(result.current).toBe('connecting');

    // info 有内容了
    rerender({ isStreaming: true, hasContent: true });
    expect(result.current).toBeNull();
  });

  // info 测试 7: thinking 状态在 2 秒后不会继续转换
  it('thinking 状态保持稳定不继续转换', () => {
    const { result } = renderHook(() => usePlaceholderStatus(true, false));

    // info 快进 5 秒（超过 2 秒转换点）
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    // info 仍应为 thinking（除非有内容才返回 null）
    expect(result.current).toBe('thinking');
  });
});
