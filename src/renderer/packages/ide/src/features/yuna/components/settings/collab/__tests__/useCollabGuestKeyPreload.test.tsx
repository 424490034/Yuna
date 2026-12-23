/**
 * guest 密钥预载 hook 测试：成功、失败降级、去重与重试。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { CollabRpcBody, CollabRpcResponse } from '../../../../../../../../agent-chat/src/types/collabTypes';
import { useCollabGuestKeyPreload } from '../../../../../../../../agent-chat/src/components/settings/collab/useCollabGuestKeyPreload';

/** 可控响应 */
interface DeferredResponse {
  /** 响应 Promise */
  promise: Promise<CollabRpcResponse>;
  /** 完成 */
  resolve: (response: CollabRpcResponse) => void;
}

/** 创建可控响应 */
function createDeferred(): DeferredResponse {
  let resolveResponse: (response: CollabRpcResponse) => void = () => undefined;
  const promise = new Promise<CollabRpcResponse>(resolve => {
    resolveResponse = resolve;
  });
  return { promise, resolve: response => resolveResponse(response) };
}

/** 预载入参 */
const BASE = {
  active: true,
  roomId: 'room_1',
  relayUrl: 'wss://relay.example/r',
  relayToken: '',
  passphrase: 'pw',
};

describe('useCollabGuestKeyPreload', () => {
  it('预取成功后状态变为 ready 且请求携带凭证', async () => {
    const pending: DeferredResponse[] = [];
    const send = jest.fn((body: CollabRpcBody): Promise<CollabRpcResponse> => {
      if (body.action === 'cancel-preload') {
        return Promise.resolve({ ok: true });
      }
      const deferred = createDeferred();
      pending.push(deferred);
      return deferred.promise;
    });
    const { result } = renderHook(() => useCollabGuestKeyPreload({ ...BASE, send }));
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(result.current.status).toBe('loading');
    await act(async () => {
      pending[0].resolve({ ok: true });
      await pending[0].promise;
    });
    expect(result.current.status).toBe('ready');
    expect(send.mock.calls[0][0]).toMatchObject({
      action: 'preload-key',
      roomId: 'room_1',
      relayUrl: 'wss://relay.example/r',
      passphrase: 'pw',
    });
  });

  it('预取失败返回 failed 且暴露错误分类，可重试', async () => {
    const pending: DeferredResponse[] = [];
    const send = jest.fn((body: CollabRpcBody): Promise<CollabRpcResponse> => {
      if (body.action === 'cancel-preload') {
        return Promise.resolve({ ok: true });
      }
      const deferred = createDeferred();
      pending.push(deferred);
      return deferred.promise;
    });
    const { result } = renderHook(() => useCollabGuestKeyPreload({ ...BASE, send }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      pending[0].resolve({ ok: false, code: 'timeout', error: '预取超时' });
      await pending[0].promise;
    });
    expect(result.current.status).toBe('failed');
    expect(result.current.code).toBe('timeout');

    act(() => result.current.retry());
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(result.current.status).toBe('loading');
  });

  it('相同凭证重渲染不会重复发起预取', async () => {
    const pending: DeferredResponse[] = [];
    const send = jest.fn((body: CollabRpcBody): Promise<CollabRpcResponse> => {
      if (body.action === 'cancel-preload') {
        return Promise.resolve({ ok: true });
      }
      const deferred = createDeferred();
      pending.push(deferred);
      return deferred.promise;
    });
    const { rerender } = renderHook(() => useCollabGuestKeyPreload({ ...BASE, send }));
    await waitFor(() => expect(pending).toHaveLength(1));
    rerender();
    expect(pending).toHaveLength(1);
    expect(send.mock.calls.filter(call => call[0].action === 'preload-key')).toHaveLength(1);
  });

  it('房间号变化时取消旧请求并预取新房间', async () => {
    const pending: DeferredResponse[] = [];
    const send = jest.fn((body: CollabRpcBody): Promise<CollabRpcResponse> => {
      if (body.action === 'cancel-preload') {
        return Promise.resolve({ ok: true });
      }
      const deferred = createDeferred();
      pending.push(deferred);
      return deferred.promise;
    });
    const { rerender } = renderHook(
      (props: typeof BASE) => useCollabGuestKeyPreload({ ...props, send }),
      { initialProps: BASE },
    );
    await waitFor(() => expect(pending).toHaveLength(1));
    rerender({ ...BASE, roomId: 'room_2' });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(send.mock.calls.some(call => call[0].action === 'cancel-preload')).toBe(true);
  });
});
