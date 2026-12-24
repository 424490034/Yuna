/** 会话投影面与 Host projection 桥回归。 */
import type { DshSessionEvent } from '../../../../../../../../agent-chat/src/vendor/shared/ide/dshSessionEventTypes';
import type { DshSessionEventSource } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';
import { createDshEventProjectionFace } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionFace';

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
});
