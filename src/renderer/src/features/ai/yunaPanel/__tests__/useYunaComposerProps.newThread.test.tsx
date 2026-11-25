// info 新建会话防重入测试：连续触发只建一次、进行中忽略、完成后恢复、失败可见
import { act, renderHook } from '@testing-library/react';
import { useYunaComposerProps } from '../useYunaComposerProps';
import type { UseYunaComposerPropsParams } from '../useYunaComposerProps';

// info panelEntry 闭包依赖 import.meta.env，测试以真实纯函数与附件 hook 替代
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info 真实 wire 文本序列化器（纯函数）
  const composerSegments = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/composerSegments')
  >('../../../../../packages/ide/src/features/yuna/utils/composerSegments');
  // info 真实附件落盘/拖拽 hook
  const attachments = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/hooks/useComposerAttachments')
  >('../../../../../packages/ide/src/features/yuna/hooks/useComposerAttachments');
  // info 输入片段 store（真实实现）
  const composerStore = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/composerStore')
  >('../../../../../packages/ide/src/features/yuna/utils/composerStore');
  return {
    segmentsToWireText: composerSegments.segmentsToWireText,
    useComposerAttachments: attachments.useComposerAttachments,
    composerSegmentsStore: composerStore.composerSegmentsStore,
  };
});

// info 构造 host hook 入参
function buildParams(
  overrides: Partial<UseYunaComposerPropsParams> = {},
): UseYunaComposerPropsParams {
  return {
    t: (key: string) => key,
    isStreaming: false,
    hasConversation: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    hasUsableModel: true,
    hasModelOptions: true,
    modelPillLabel: 'Model 1',
    modelError: null,
    ...overrides,
  };
}

// info 创建可手动完成的 Promise
function createDeferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason?: unknown) => void;
} {
  let resolve: () => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useYunaComposerProps 新建会话', () => {
  it('连续触发只调用一次，进行中保持 pending，完成后恢复', async () => {
    // info 挂起建会请求，直到测试主动 resolve
    const deferred = createDeferred();
    const createSession = jest.fn(() => deferred.promise);
    const { result } = renderHook(() => useYunaComposerProps(buildParams({ createSession })));

    act(() => {
      result.current.sharedComposerProps.onNewThread?.();
      result.current.sharedComposerProps.onNewThread?.();
      result.current.sharedComposerProps.onNewThread?.();
    });

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(result.current.sharedComposerProps.newThreadPending).toBe(true);

    await act(async () => {
      deferred.resolve();
      await deferred.promise;
    });

    expect(result.current.sharedComposerProps.newThreadPending).toBe(false);

    await act(async () => {
      result.current.sharedComposerProps.onNewThread?.();
    });

    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it('createSession 异常给出可见提示并复位 pending', async () => {
    // info 失败提示收集器
    const flash = jest.fn();
    const createSession = jest.fn(async () => {
      throw new Error('boom');
    });
    const { result } = renderHook(() =>
      useYunaComposerProps(buildParams({ createSession, flashComposerAttachErr: flash })),
    );

    await act(async () => {
      result.current.sharedComposerProps.onNewThread?.();
    });

    expect(flash).toHaveBeenCalledWith('composer.newThreadFailed');
    expect(result.current.sharedComposerProps.newThreadPending).toBe(false);

    // info 失败后允许重试
    await act(async () => {
      result.current.sharedComposerProps.onNewThread?.();
    });

    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it('未提供 createSession 时安全忽略', () => {
    const { result } = renderHook(() => useYunaComposerProps(buildParams()));

    act(() => {
      result.current.sharedComposerProps.onNewThread?.();
    });

    expect(result.current.sharedComposerProps.newThreadPending).toBe(false);
  });
});

describe('useYunaComposerProps 中止生成', () => {
  it('请求期间保持 stopping 并防重复触发，完成后复位', async () => {
    // info 延迟中止，模拟请求耗时
    const deferred = createDeferred();
    const stopGeneration = jest.fn(() => deferred.promise);
    const { result } = renderHook(() =>
      useYunaComposerProps(buildParams({ isStreaming: true, stopGeneration })),
    );

    act(() => {
      result.current.sharedComposerProps.onAbort?.();
      result.current.sharedComposerProps.onAbort?.();
      result.current.sharedComposerProps.onAbort?.();
    });

    expect(stopGeneration).toHaveBeenCalledTimes(1);
    expect(result.current.sharedComposerProps.stopping).toBe(true);

    await act(async () => {
      deferred.resolve();
      await deferred.promise;
      // info 等待 finally 链完成，避免 act 外状态更新
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.sharedComposerProps.stopping).toBe(false);

    // info 完成后允许再次中止
    await act(async () => {
      result.current.sharedComposerProps.onAbort?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(stopGeneration).toHaveBeenCalledTimes(2);
  });

  it('中止失败时可见提示并复位 stopping', async () => {
    // info 失败提示桩
    const flash = jest.fn();
    const stopGeneration = jest.fn(async () => {
      throw new Error('abort-failed');
    });
    const { result } = renderHook(() =>
      useYunaComposerProps(
        buildParams({ isStreaming: true, stopGeneration, flashComposerAttachErr: flash }),
      ),
    );

    await act(async () => {
      result.current.sharedComposerProps.onAbort?.();
      // info 等待 catch/finally 链完成
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(flash).toHaveBeenCalledWith('app.stopAbortFailed');
    expect(result.current.sharedComposerProps.stopping).toBe(false);
  });
});
