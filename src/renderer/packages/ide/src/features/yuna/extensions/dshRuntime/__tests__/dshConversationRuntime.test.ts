/**
 * @jest-environment node
 */
import type {
  DshEventWindowSnapshot,
  DshSessionEvent,
  DshSessionEventEntry,
} from '../../../../../../../agent-chat/src/vendor/shared/ide/dshSessionEventTypes';
import {
  DshConversationRuntime,
  type DshConversationViewBuilder,
  type DshConversationViewNode,
} from '../dshConversationRuntime';
import type { DshSessionEventSource } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

function event(type: string, seq: number, data: DshSessionEvent['data']): DshSessionEvent {
  return { type, seq, time: seq, data };
}

function sourceOf(initial: readonly DshSessionEvent[] = []): {
  source: DshSessionEventSource;
  append(event: DshSessionEvent): void;
  appendTransient(attemptId: string, seq: number): void;
} {
  let snapshot: DshEventWindowSnapshot = {
    entries: initial.map((item) => ({ type: 'event', event: item })),
    hasMore: false,
    revision: 0,
    change: { kind: 'replace', entries: initial.map((item) => ({ type: 'event', event: item })) },
  };
  const listeners = new Set<() => void>();
  const publish = (entry: DshSessionEventEntry): void => {
    const entries = [...snapshot.entries, entry];
    snapshot = {
      entries,
      hasMore: false,
      revision: snapshot.revision + 1,
      change: { kind: 'append', entries: [entry] },
    };
    for (const listener of [...listeners]) listener();
  };
  const source: DshSessionEventSource = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    source,
    append(item) {
      publish({ type: 'event', event: item });
    },
    appendTransient(attemptId, seq) {
      publish({
        type: 'transient',
        event: {
          type: 'assistant/live-chunk',
          seq,
          time: seq,
          data: {
            attemptId,
            turn: 1,
            step: 1,
            chunk: { type: 'text-delta', index: 0, text: `c${seq}` },
          },
        },
      });
    },
  };
}

describe('DshConversationRuntime', () => {
  it('按官方 Definition 生命周期装配节点，并把 turn/step 位置和 View snapshot 暴露给 useConversation', () => {
    const runtime = new DshConversationRuntime();
    const feed = sourceOf([
      event('turn/start', 1, { turn: 1 }),
      event('step/start', 2, { turn: 1, step: 1 }),
      event('test/message', 3, { id: 'message-1', text: 'first' }),
    ]);
    const snapshots: unknown[] = [];
    runtime.events.register({
      kind: 'test-message',
      target: 'demo',
      match: (item) => item.type === 'test/message'
        ? { id: String((item.data as { id: string }).id), role: 'start' }
        : null,
      start: (_context, match) => ({
        text: String((match.event.data as { text: string }).text),
        locationKind: (match.location as { kind: string }).kind,
        turn: ((match.location as { turn?: { turn?: number } }).turn?.turn),
      }),
      update: (context, match) => ({
        ...(context.state as Record<string, unknown>),
        text: String((match.event.data as { text: string }).text),
      }),
      buildLocationData: (_context, scope) => scope === 'turn'
        ? { kind: 'turn', turn: 1, key: 'messageCount', value: 1 }
        : null,
      buildViewNode: (context) => {
        const state = context.state as { text: string; locationKind: string; turn: number };
        return {
          key: context.key as string,
          kind: 'test-message',
          id: context.id as string,
          target: 'demo',
          data: state,
        };
      },
    });
    runtime.views.register({
      target: 'demo',
      create: (): DshConversationViewBuilder => ({
        replace(input) {
          snapshots.push(input);
          const turns = (input.timeline as { turns: Map<number, { data: { get(key: string): unknown } }> }).turns;
          return { nodes: input.nodes, messageCount: turns.get(1)?.data.get('messageCount') };
        },
      }),
      isActive: (snapshot) => {
        const nodes = (snapshot as { nodes?: readonly DshConversationViewNode[] }).nodes;
        return Boolean(nodes?.length);
      },
    });

    const binding = { eventSource: feed.source } as Parameters<DshConversationRuntime['sourceFor']>[0];
    const source = runtime.sourceFor(binding);
    const listener = jest.fn();
    const unsubscribe = source.subscribe(listener);
    const first = source.getSnapshot();
    expect(first.views.get('demo')).toEqual({
      messageCount: 1,
      nodes: [{
        key: '12:test-message' + 'message-1',
        kind: 'test-message',
        id: 'message-1',
        target: 'demo',
        data: { text: 'first', locationKind: 'step', turn: 1 },
      }],
    });
    expect(first.activeTargets.has('demo')).toBe(true);
    expect(snapshots.length).toBeGreaterThanOrEqual(1);

    feed.append(event('test/message', 4, { id: 'message-2', text: 'second' }));
    expect(listener).toHaveBeenCalled();
    const second = source.getSnapshot().views.get('demo') as { nodes: DshConversationViewNode[] };
    expect(second.nodes.map((node) => node.id)).toEqual(['message-1', 'message-2']);
    expect((snapshots.at(-1) as { timeline: { turnOrder: number[] } }).timeline.turnOrder).toEqual([1]);
    unsubscribe();
  });

  it('支持本地更新、exclusive 认领与 fallback，并在注册变化后重建视图', () => {
    const runtime = new DshConversationRuntime();
    const feed = sourceOf([
      event('test/message', 1, { id: 'same', text: 'one' }),
      event('test/message', 2, { id: 'same', text: 'two' }),
      event('test/unknown', 3, { text: 'other' }),
    ]);
    runtime.events.register({
      kind: 'exclusive',
      target: 'demo',
      match: (item) => item.type === 'test/message'
        ? { id: 'same', role: item.seq === 1 ? 'start' : 'update', exclusive: true }
        : null,
      start: (_context, match) => (match.event.data as { text: string }).text,
      update: (_context, match) => (match.event.data as { text: string }).text,
      buildViewNode: (context) => ({
        key: context.key as string,
        kind: 'exclusive',
        id: context.id as string,
        target: 'demo',
        data: context.state,
      }),
    });
    runtime.events.register({
      kind: 'shadowed',
      target: 'demo',
      match: (item) => item.type === 'test/message' ? { id: 'shadowed', role: 'start' } : null,
      start: () => 'shadowed',
      update: (context) => context.state,
      buildViewNode: (context) => ({
        key: context.key as string,
        kind: 'shadowed',
        id: context.id as string,
        target: 'demo',
        data: context.state,
      }),
    });
    runtime.events.registerFallback({
      kind: 'fallback',
      target: 'demo',
      match: (item) => item.type === 'test/unknown' ? { id: 'fallback', role: 'start' } : null,
      start: (_context, match) => match.event.type,
      update: (context) => context.state,
      buildViewNode: (context) => ({
        key: context.key as string,
        kind: 'fallback',
        id: context.id as string,
        target: 'demo',
        data: context.state,
      }),
    });
    runtime.views.register({
      target: 'demo',
      create: () => ({
        replace: (input) => ({ nodes: input.nodes }),
      }),
      isActive: () => true,
    });
    const binding = { eventSource: feed.source } as Parameters<DshConversationRuntime['sourceFor']>[0];
    const source = runtime.sourceFor(binding);
    source.subscribe(() => undefined);
    const nodes = (source.getSnapshot().views.get('demo') as { nodes: DshConversationViewNode[] }).nodes;
    expect(nodes.map((node) => [node.kind, node.data])).toEqual([
      ['exclusive', 'two'],
      ['fallback', 'test/unknown'],
    ]);
  });

  it('同一帧内的实时助手片段合并为一次会话视图装配', () => {
    const originalRequest = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback): number => {
        const id = nextFrame++;
        frames.set(id, callback);
        return id;
      },
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      configurable: true,
      value: (id: number): void => {
        frames.delete(id);
      },
    });
    try {
      const runtime = new DshConversationRuntime();
      let assemblyCount = 0;
      runtime.views.register({
        target: 'demo',
        create: () => ({
          replace: (input) => {
            assemblyCount += 1;
            return { nodes: input.nodes };
          },
        }),
        isActive: () => false,
      });
      const feed = sourceOf();
      const binding = { eventSource: feed.source } as Parameters<DshConversationRuntime['sourceFor']>[0];
      const source = runtime.sourceFor(binding);
      const listener = jest.fn();
      const unsubscribe = source.subscribe(listener);
      const initialAssemblies = assemblyCount;
      listener.mockClear();

      for (let index = 0; index < 30; index += 1) {
        feed.appendTransient('attempt-1', index);
      }
      expect(assemblyCount).toBe(initialAssemblies);
      expect(listener).not.toHaveBeenCalled();
      expect(frames.size).toBe(1);

      for (const [id, callback] of [...frames]) {
        frames.delete(id);
        callback(0);
      }
      expect(assemblyCount).toBe(initialAssemblies + 1);
      expect(listener).toHaveBeenCalledTimes(1);

      for (let index = 30; index < 33; index += 1) {
        feed.appendTransient('attempt-1', index);
      }
      expect(frames.size).toBe(1);
      feed.append(event('test/durable', 1, {}));
      expect(frames.size).toBe(0);
      expect(assemblyCount).toBe(initialAssemblies + 2);
      expect(listener).toHaveBeenCalledTimes(2);
      unsubscribe();
    } finally {
      if (originalRequest === undefined) {
        delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
      } else {
        Object.defineProperty(globalThis, 'requestAnimationFrame', {
          configurable: true,
          value: originalRequest,
        });
      }
      if (originalCancel === undefined) {
        delete (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
      } else {
        Object.defineProperty(globalThis, 'cancelAnimationFrame', {
          configurable: true,
          value: originalCancel,
        });
      }
    }
  });
});
