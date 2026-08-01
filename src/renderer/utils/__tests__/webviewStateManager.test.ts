// info Webview 状态管理器单元测试
// info 与 cherry-studio 的 webviewStateManager 行为对齐

import {
  setWebviewLoaded,
  getWebviewLoaded,
  clearWebviewState,
  clearAllWebviewStates,
  getLoadedAppIds,
  onWebviewStateChange,
  waitForWebviewLoaded,
} from '../webviewStateManager';

describe('webviewStateManager', () => {
  // info 每个测试前清空所有状态
  beforeEach(() => {
    clearAllWebviewStates();
  });

  describe('setWebviewLoaded / getWebviewLoaded', () => {
    // info 设置和获取加载状态
    it('应该设置和获取加载状态', () => {
      setWebviewLoaded('app-1', true);
      expect(getWebviewLoaded('app-1')).toBe(true);

      setWebviewLoaded('app-1', false);
      expect(getWebviewLoaded('app-1')).toBe(false);
    });

    // info 未设置时返回 false
    it('应该对未设置的 App 返回 false', () => {
      expect(getWebviewLoaded('unknown-app')).toBe(false);
    });

    // info 多个 App 状态独立
    it('应该支持多个 App 的独立状态', () => {
      setWebviewLoaded('app-1', true);
      setWebviewLoaded('app-2', false);

      expect(getWebviewLoaded('app-1')).toBe(true);
      expect(getWebviewLoaded('app-2')).toBe(false);
    });
  });

  describe('clearWebviewState', () => {
    // info 清除单个 App 状态
    it('应该清除指定 App 的状态', () => {
      setWebviewLoaded('app-1', true);
      clearWebviewState('app-1');

      expect(getWebviewLoaded('app-1')).toBe(false);
    });

    // info 清除不存在的 App 不报错
    it('应该安全清除不存在的 App', () => {
      expect(() => clearWebviewState('nonexistent')).not.toThrow();
    });
  });

  describe('clearAllWebviewStates', () => {
    // info 清除所有状态
    it('应该清除所有 App 的状态', () => {
      setWebviewLoaded('app-1', true);
      setWebviewLoaded('app-2', true);

      clearAllWebviewStates();

      expect(getWebviewLoaded('app-1')).toBe(false);
      expect(getWebviewLoaded('app-2')).toBe(false);
    });
  });

  describe('getLoadedAppIds', () => {
    // info 获取已加载的 App 列表
    it('应该返回已加载的 App ID 列表', () => {
      setWebviewLoaded('app-1', true);
      setWebviewLoaded('app-2', false);
      setWebviewLoaded('app-3', true);

      const loadedIds = getLoadedAppIds();
      expect(loadedIds).toContain('app-1');
      expect(loadedIds).toContain('app-3');
      expect(loadedIds).not.toContain('app-2');
    });

    // info 无已加载 App 时返回空数组
    it('应该在无已加载 App 时返回空数组', () => {
      expect(getLoadedAppIds()).toEqual([]);
    });
  });

  describe('onWebviewStateChange', () => {
    // info 订阅状态变更
    it('应该在状态变更时通知监听器', () => {
      const listener = jest.fn();
      const unsubscribe = onWebviewStateChange('app-1', listener);

      setWebviewLoaded('app-1', true);
      expect(listener).toHaveBeenCalledWith(true);

      setWebviewLoaded('app-1', false);
      expect(listener).toHaveBeenCalledWith(false);

      unsubscribe();
    });

    // info 取消订阅后不再通知
    it('应该在取消订阅后不再通知', () => {
      const listener = jest.fn();
      const unsubscribe = onWebviewStateChange('app-1', listener);

      unsubscribe();
      setWebviewLoaded('app-1', true);

      expect(listener).not.toHaveBeenCalled();
    });

    // info 多个监听器
    it('应该支持多个监听器同时订阅', () => {
      const listener1 = jest.fn();
      const listener2 = jest.fn();

      onWebviewStateChange('app-1', listener1);
      onWebviewStateChange('app-1', listener2);

      setWebviewLoaded('app-1', true);

      expect(listener1).toHaveBeenCalledWith(true);
      expect(listener2).toHaveBeenCalledWith(true);
    });

    // info 监听器错误不影响其他监听器
    it('应该在监听器抛出错误时不影响其他监听器', () => {
      const errorListener = jest.fn(() => {
        throw new Error('listener error');
      });
      const normalListener = jest.fn();

      onWebviewStateChange('app-1', errorListener);
      onWebviewStateChange('app-1', normalListener);

      setWebviewLoaded('app-1', true);

      expect(errorListener).toHaveBeenCalled();
      expect(normalListener).toHaveBeenCalledWith(true);
    });

    // info clearWebviewState 清除监听器
    it('应该在 clearWebviewState 时自动清除监听器', () => {
      const listener = jest.fn();
      onWebviewStateChange('app-1', listener);

      clearWebviewState('app-1');
      setWebviewLoaded('app-1', true);

      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('waitForWebviewLoaded', () => {
    // info 已加载时立即 resolve
    it('应该在已加载时立即 resolve', async () => {
      setWebviewLoaded('app-1', true);

      const result = await waitForWebviewLoaded('app-1', 1000);
      expect(result).toBe(true);
    });

    // info 等待加载完成后 resolve
    it('应该在加载完成后 resolve', async () => {
      const promise = waitForWebviewLoaded('app-1', 5000);

      // info 延迟设置加载状态
      setTimeout(() => setWebviewLoaded('app-1', true), 100);

      const result = await promise;
      expect(result).toBe(true);
    });

    // info 超时后 resolve(false)
    it('应该在超时后 resolve(false)', async () => {
      const result = await waitForWebviewLoaded('app-1', 100);
      expect(result).toBe(false);
    });

    // info timeout=0 不超时
    it('应该在 timeout=0 时不触发超时', async () => {
      const promise = waitForWebviewLoaded('app-1', 0);

      setTimeout(() => setWebviewLoaded('app-1', true), 100);

      const result = await promise;
      expect(result).toBe(true);
    });
  });
});