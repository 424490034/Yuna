// info 双向同步测试
// info 测试 useBidirectionalSync hook 的防抖、冲突解决、脏检测、同步状态管理

import { renderHook, act, waitFor } from '@testing-library/react';
import { useBidirectionalSync } from '../useBidirectionalSync';
import { SyncOperationState } from '../types';

// info 辅助函数：创建稳定的模拟同步选项（必须在 renderHook 外部调用）
// info 避免每次渲染创建新函数引用导致 useEffect 无限循环
function createStableOptions<T>(overrides: {
  loadRemote?: jest.Mock;
  saveRemote?: jest.Mock;
  debounceMs?: number;
  compare?: (a: T, b: T) => boolean;
  onConflict?: (local: T, remote: T) => T;
} = {}) {
  return {
    loadRemote: overrides.loadRemote ?? jest.fn().mockResolvedValue(null),
    saveRemote: overrides.saveRemote ?? jest.fn().mockResolvedValue(undefined),
    debounceMs: overrides.debounceMs ?? 0,
    compare: overrides.compare,
    onConflict: overrides.onConflict,
  };
}

describe('useBidirectionalSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始值
  it('应该使用初始值初始化', () => {
    const options = createStableOptions();
    const { result } = renderHook(() =>
      useBidirectionalSync('key-1', 'initial', options),
    );

    expect(result.current.value).toBe('initial');
    expect(result.current.state.isSynced).toBe(true);
    expect(result.current.state.isDirty).toBe(false);
    expect(result.current.state.hasConflict).toBe(false);
  });

  // info 测试初始加载远程数据
  it('应该在初始化时加载远程数据', async () => {
    const options = createStableOptions({
      loadRemote: jest.fn().mockResolvedValue('remote-value'),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-2', 'initial', options),
    );

    await waitFor(() => {
      expect(options.loadRemote).toHaveBeenCalledWith('key-2');
    });

    await waitFor(() => {
      expect(result.current.value).toBe('remote-value');
    });
  });

  // info 测试远程数据为 null 时保持初始值
  it('应该在远程数据为 null 时保持初始值', async () => {
    const options = createStableOptions({
      loadRemote: jest.fn().mockResolvedValue(null),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-3', 'initial', options),
    );

    await waitFor(() => {
      expect(options.loadRemote).toHaveBeenCalled();
    });

    expect(result.current.value).toBe('initial');
  });

  // info 测试设置值
  it('应该能通过 setValue 更新本地值', () => {
    const options = createStableOptions();
    const { result } = renderHook(() =>
      useBidirectionalSync('key-4', 'initial', options),
    );

    act(() => {
      result.current.setValue('updated');
    });

    expect(result.current.value).toBe('updated');
  });

  // info 测试设置值后标记脏数据
  it('应该在设置值后标记 isDirty', () => {
    const options = createStableOptions();
    const { result } = renderHook(() =>
      useBidirectionalSync('key-5', 'initial', options),
    );

    act(() => {
      result.current.setValue('updated');
    });

    expect(result.current.state.isDirty).toBe(true);
    expect(result.current.state.isSynced).toBe(false);
  });

  // info 测试保存成功
  it('应该调用 saveRemote 保存数据', async () => {
    const options = createStableOptions({
      saveRemote: jest.fn().mockResolvedValue(undefined),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-6', 'initial', options),
    );

    act(() => {
      result.current.setValue('updated');
    });

    await waitFor(() => {
      expect(options.saveRemote).toHaveBeenCalledWith('key-6', 'updated');
    });

    await waitFor(() => {
      expect(result.current.state.isSynced).toBe(true);
      expect(result.current.state.isDirty).toBe(false);
    });
  });

  // info 测试保存失败
  it('应该在 saveRemote 失败时设置错误状态', async () => {
    const options = createStableOptions({
      saveRemote: jest.fn().mockRejectedValue(new Error('保存失败')),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-7', 'initial', options),
    );

    act(() => {
      result.current.setValue('updated');
    });

    await waitFor(() => {
      expect(result.current.state.operationState).toBe(SyncOperationState.ERROR);
      expect(result.current.state.error).toBeDefined();
    });
  });

  // info 测试强制同步（无冲突）
  it('应该强制同步且无冲突时更新本地值', async () => {
    const options = createStableOptions({
      loadRemote: jest.fn().mockResolvedValue('remote-updated'),
      saveRemote: jest.fn().mockResolvedValue(undefined),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-8', 'initial', options),
    );

    await waitFor(() => {
      expect(options.loadRemote).toHaveBeenCalled();
    });

    await act(async () => {
      await result.current.forceSync();
    });

    await waitFor(() => {
      expect(result.current.value).toBe('remote-updated');
    });
  });

  // info 测试冲突检测
  it('应该在本地和远程都有修改时检测冲突', async () => {
    const options = createStableOptions({
      loadRemote: jest.fn().mockResolvedValue('remote-changed'),
      saveRemote: jest.fn().mockResolvedValue(undefined),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-9', 'initial', options),
    );

    await waitFor(() => {
      expect(options.loadRemote).toHaveBeenCalled();
    });

    act(() => {
      result.current.setValue('local-changed');
    });

    await act(async () => {
      await result.current.forceSync();
    });

    expect(result.current.state.hasConflict).toBe(true);
    expect(result.current.state.localValue).toBe('local-changed');
    expect(result.current.state.remoteValue).toBe('remote-changed');
  });

  // info 测试冲突解决回调
  it('应该在有冲突回调时自动解决冲突', async () => {
    const onConflict = jest.fn((local: string, remote: string) => `${local}+${remote}`);
    const options = createStableOptions({
      loadRemote: jest.fn().mockResolvedValue('remote-changed'),
      saveRemote: jest.fn().mockResolvedValue(undefined),
      onConflict,
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-10', 'initial', options),
    );

    await waitFor(() => {
      expect(options.loadRemote).toHaveBeenCalled();
    });

    act(() => {
      result.current.setValue('local-changed');
    });

    await act(async () => {
      await result.current.forceSync();
    });

    expect(onConflict).toHaveBeenCalledWith('local-changed', 'remote-changed');
    expect(result.current.value).toBe('local-changed+remote-changed');
    expect(result.current.state.hasConflict).toBe(false);
  });

  // info 测试手动解决冲突
  it('应该能手动解决冲突', async () => {
    const options = createStableOptions({
      loadRemote: jest.fn().mockResolvedValue('remote-changed'),
      saveRemote: jest.fn().mockResolvedValue(undefined),
    });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-11', 'initial', options),
    );

    await waitFor(() => {
      expect(options.loadRemote).toHaveBeenCalled();
    });

    act(() => {
      result.current.setValue('local-changed');
    });

    await act(async () => {
      await result.current.forceSync();
    });

    expect(result.current.state.hasConflict).toBe(true);

    act(() => {
      result.current.resolveConflict('resolved-value');
    });

    expect(result.current.value).toBe('resolved-value');
    expect(result.current.state.hasConflict).toBe(false);
  });

  // info 测试自定义比较函数
  it('应该使用自定义比较函数进行脏检测', () => {
    const compare = jest.fn((a: { id: string; name?: string }, b: { id: string; name?: string }) => a.id === b.id);
    const options = createStableOptions({ compare });
    const { result } = renderHook(() =>
      useBidirectionalSync('key-12', { id: '1', name: 'test' }, options),
    );

    act(() => {
      result.current.setValue({ id: '1', name: 'updated' });
    });

    expect(compare).toHaveBeenCalled();
    expect(result.current.state.isDirty).toBe(false);
  });
});