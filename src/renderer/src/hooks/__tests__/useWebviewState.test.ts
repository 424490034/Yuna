// info useWebviewState Hook 单元测试
// info 验证 Hook 的状态管理和自动清理行为

import { renderHook, act } from '@testing-library/react';
import { useWebviewState } from '../useWebviewState';
import {
  clearAllWebviewStates,
  setWebviewLoaded,
  getWebviewLoaded,
} from '../../../utils/webviewStateManager';

describe('useWebviewState', () => {
  // info 每个测试前清空全局状态
  beforeEach(() => {
    clearAllWebviewStates();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // info 初始加载状态
  it('应该在挂载时获取初始加载状态', () => {
    setWebviewLoaded('test-app', true);

    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    expect(result.current.loaded).toBe(true);
  });

  // info 未加载时返回 false
  it('应该在未加载时返回 false', () => {
    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    expect(result.current.loaded).toBe(false);
  });

  // info setLoaded 更新状态
  it('应该在 setLoaded 后更新状态', () => {
    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    act(() => {
      result.current.setLoaded(true);
    });

    expect(result.current.loaded).toBe(true);
    expect(getWebviewLoaded('test-app')).toBe(true);
  });

  // info 外部状态变更同步到 Hook
  it('应该在外部状态变更时同步到 Hook', () => {
    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    act(() => {
      setWebviewLoaded('test-app', true);
    });

    expect(result.current.loaded).toBe(true);
  });

  // info 不同 App ID 状态独立
  it('应该支持不同 App ID 的状态独立', () => {
    const { result: result1 } = renderHook(() =>
      useWebviewState({ appId: 'app-1' }),
    );
    const { result: result2 } = renderHook(() =>
      useWebviewState({ appId: 'app-2' }),
    );

    act(() => {
      result1.current.setLoaded(true);
    });

    expect(result1.current.loaded).toBe(true);
    expect(result2.current.loaded).toBe(false);
  });

  // info waitForLoaded 已加载时立即 resolve
  it('应该在已加载时 waitForLoaded 立即 resolve', async () => {
    setWebviewLoaded('test-app', true);

    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    const loaded = await result.current.waitForLoaded();
    expect(loaded).toBe(true);
  });

  // info waitForLoaded 超时
  it('应该在超时后 waitForLoaded resolve(false)', async () => {
    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app', timeout: 1000 }),
    );

    const promise = result.current.waitForLoaded();

    // info 快进到超时
    act(() => {
      jest.advanceTimersByTime(1001);
    });

    const loaded = await promise;
    expect(loaded).toBe(false);
  });

  // info clear 清除状态
  it('应该在 clear 后清除状态', () => {
    const { result } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    act(() => {
      result.current.setLoaded(true);
    });

    act(() => {
      result.current.clear();
    });

    expect(result.current.loaded).toBe(false);
    expect(getWebviewLoaded('test-app')).toBe(false);
  });

  // info 组件卸载时取消订阅
  it('应该在组件卸载时取消订阅', () => {
    const { unmount } = renderHook(() =>
      useWebviewState({ appId: 'test-app' }),
    );

    unmount();

    // info 卸载后外部状态变更不应报错
    act(() => {
      setWebviewLoaded('test-app', true);
    });

    // info 状态已订阅取消，Hook 内的状态不会再更新
    // info 但全局状态已变更
    expect(getWebviewLoaded('test-app')).toBe(true);
  });
});