/** 会话投影面与 Host projection 桥回归。 */
import { act, renderHook } from '@testing-library/react';
import type { DshSessionEvent } from '../../../../../../../../agent-chat/src/vendor/shared/ide/dshSessionEventTypes';
import type { DshSessionEventSource } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';
import { createDshEventProjectionFace } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionFace';
import { observableHook } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/dshSlotBindings';

function sourceOf(initial: readonly DshSessionEvent[] = []): {
  source: DshSessionEventSource;
  replace(events: readonly DshSessionEvent[]): void;
} {
  let events = initial;
  const listeners = new Set<() => void>();
  const snapshot = () => ({
    entries: events.map(event => ({ type: 'event' as const, event })),
    hasMore: false, revision: 0, change: { kind: 'replace' as const, entries: [] },
  });
  return {
    source: {
      getSnapshot: snapshot,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    replace(next) {
      events = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

describe('createDshEventProjectionFace', () => {
  afterEach(() => {
    delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  });

  it('无 Host projection 时本地折叠 actionCards，并随事件源更新', () => {
    (window as unknown as { yunaShell?: unknown }).yunaShell = {
      invoke: jest.fn().mockResolvedValue({ ok: false, error: 'session-projections-unavailable' }),
    };
    const feed = sourceOf();
    const projection = createDshEventProjectionFace('thread-1', feed.source).faceOf('actionCards');
    const listener = jest.fn();
    const unsubscribe = projection.subscribe(listener);
    feed.replace([{
      type: 'assistant/message', seq: 1, time: 1, data: {
        turn: 1,
        message: {
          id: 'message-1',
          content: [{ type: 'text', text: '```action-card\n{"action":"x","title":"T","brief":"B","details":{}}\n```' }],
        },
      },
    }]);
    expect(projection.getSnapshot()).toMatchObject({
      proposals: { 'message-1': { cardId: 'message-1', action: 'x' } },
    });
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it('Host 返回官方 projection wire 时以其值为准', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, values: { goal: { id: 'g1' } } });
    (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke };
    const feed = sourceOf();
    const projection = createDshEventProjectionFace('thread-1', feed.source).faceOf('goal');
    const unsubscribe = projection.subscribe(() => undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('dsh:readSessionProjections', { threadId: 'thread-1', keys: ['goal'] });
    expect(projection.getSnapshot()).toEqual({ id: 'g1' });
    unsubscribe();
  });

  it('同一 projection key 重复解析时保持投影面与选择器 hook 身份稳定', () => {
    const projections = createDshEventProjectionFace('thread-1', sourceOf().source);
    const first = projections.faceOf('modelSelection');
    const second = projections.faceOf('modelSelection');
    expect(second).toBe(first);
    expect(observableHook(second)).toBe(observableHook(first));
  });

  it('投影内容刷新引发的重渲染只复用既有订阅，不重复请求 Host projection', async () => {
    let calls = 0;
    const invoke = jest.fn(() => {
      calls += 1;
      if (calls > 4) return new Promise(() => undefined);
      return Promise.resolve({
        ok: true,
        values: { modelSelection: { provider: 'test', model: 'test-model' } },
      });
    });
    (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke };
    const projections = createDshEventProjectionFace('thread-1', sourceOf().source);
    const { result } = renderHook(() => observableHook(projections.faceOf('modelSelection'))());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current).toEqual({ provider: 'test', model: 'test-model' });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
