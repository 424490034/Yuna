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
  return {
    segmentsToWireText: composerSegments.segmentsToWireText,
    useComposerAttachments: attachments.useComposerAttachments,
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
