/**
 * @jest-environment node
 */
// info DSH 会话兼容层测试：todo/write 投影 / 未知事件回退 / 无会话不注入 / 作用域隔离。
import {
  configureDshSessionCwdResolver,
  configureDshSessionEventBroadcaster,
  configureDshSessionScopeResolver,
  createDshSessionCompat,
  createDshToolRunContext,
  getDshAgentFacade,
  normalizeDshSessionOrigin,
  resetDshAgentFacades,
  runWithDshSessionScope,
} from '../dshSessionCompat';
import {
  buildHookContextScopeKey,
  clearHookAdditionalContext,
  takeHookAdditionalContext,
} from '../../../../hooks/hookContextCore';

afterEach(() => {
  configureDshSessionScopeResolver(() => null);
  clearHookAdditionalContext();
});

describe('dshSessionCompat', () => {
  it('todo/write 事件投影为任务清单并进入会话上下文队列', () => {
    configureDshSessionScopeResolver(() => 'thread-1');
    const session = createDshSessionCompat();
    session.append('todo/write', {
      todos: [
        { content: '写实现', status: 'completed' },
        { content: '跑验证', status: 'in_progress' },
        { content: '补文档', status: 'pending' },
      ],
    });
    const contexts = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-1' }));
    expect(contexts).toHaveLength(1);
    expect(contexts[0]).toContain('【任务清单】');
    expect(contexts[0]).toContain('- [x] 写实现');
    expect(contexts[0]).toContain('- [~] 跑验证');
    expect(contexts[0]).toContain('- [ ] 补文档');
  });

  it('未知事件按通用 JSON 投影（不静默丢弃）', () => {
    configureDshSessionScopeResolver(() => 'thread-2');
    createDshSessionCompat().append('custom/event', { foo: 'bar' });
    const contexts = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-2' }));
    expect(contexts[0]).toContain('【插件事件 custom/event】');
    expect(contexts[0]).toContain('"foo": "bar"');
  });

  it('无活动会话时不注入任何上下文', () => {
    configureDshSessionScopeResolver(() => null);
    createDshSessionCompat().append('todo/write', { todos: [{ content: 'x', status: 'pending' }] });
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'any' }))).toEqual([]);
  });

  it('不同会话作用域互不串扰', () => {
    configureDshSessionScopeResolver(() => 'thread-a');
    createDshSessionCompat().append('todo/write', { todos: [{ content: 'A', status: 'pending' }] });
    configureDshSessionScopeResolver(() => 'thread-b');
    createDshSessionCompat().append('todo/write', { todos: [{ content: 'B', status: 'pending' }] });

    const a = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-a' }));
    const b = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-b' }));
    expect(a[0]).toContain('A');
    expect(a[0]).not.toContain('B');
    expect(b[0]).toContain('B');
    expect(b[0]).not.toContain('A');
  });

  it('空 todos 不产生上下文条目', () => {
    configureDshSessionScopeResolver(() => 'thread-3');
    createDshSessionCompat().append('todo/write', { todos: [] });
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-3' }))).toEqual([]);
  });

  it('工具执行上下文补齐 agent.session 兼容面', () => {
    configureDshSessionScopeResolver(() => 'thread-4');
    const ctx = createDshToolRunContext({}) as {
      agent?: { session?: { append?: (type: string, data?: unknown) => void } };
    };
    expect(typeof ctx.agent?.session?.append).toBe('function');
    ctx.agent?.session?.append?.('todo/write', { todos: [{ content: 'T', status: 'completed' }] });
    const contexts = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-4' }));
    expect(contexts[0]).toContain('- [x] T');
  });

  it('工具执行上下文透传取消信号', () => {
    const controller = new AbortController();
    const ctx = createDshToolRunContext({ signal: controller.signal }) as { signal?: AbortSignal };
    expect(ctx.signal).toBe(controller.signal);
  });

  it('未提供信号时给一个永不中止的信号（插件直接读 exec.signal）', () => {
    const ctx = createDshToolRunContext({}) as { signal?: AbortSignal };
    expect(ctx.signal).toBeInstanceOf(AbortSignal);
    expect(ctx.signal?.aborted).toBe(false);
  });

  it('工具执行上下文含会话 header（id 与 cwd 供插件推断路径基准）', () => {
    configureDshSessionScopeResolver(() => 'thread-h');
    configureDshSessionCwdResolver(() => 'D:/workspace');
    const ctx = createDshToolRunContext({}) as {
      agent?: { session?: { header?: { id?: string; cwd?: string } } };
    };
    expect(ctx.agent?.session?.header).toEqual({ id: 'thread-h', cwd: 'D:/workspace' });
  });

  it('无会话与工作区时 header 不伪造字段', () => {
    configureDshSessionScopeResolver(() => null);
    configureDshSessionCwdResolver(() => null);
    const ctx = createDshToolRunContext({}) as {
      agent?: { session?: { header?: Record<string, unknown> } };
    };
    expect(ctx.agent?.session?.header).toEqual({});
  });

  it('ALS 执行期作用域：并行工具调用互不覆盖（各自事件落到各自会话）', async () => {
    // info 模拟两条并行工具执行：交错 await 下 ALS 各自持有作用域，不发生模块级单例覆盖
    const runTool = (threadId: string, content: string): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(() => {
          runWithDshSessionScope({ threadId, cwd: null }, () => {
            const ctx = createDshToolRunContext({}) as {
              agent?: {
                session?: { header?: { id?: string }; append?: (type: string, data?: unknown) => void };
              };
            };
            expect(ctx.agent?.session?.header?.id).toBe(threadId);
            ctx.agent?.session?.append?.('todo/write', {
              todos: [{ content, status: 'pending' }],
            });
            resolve();
          });
        }, 5);
      });
    await Promise.all([runTool('thread-p1', '并行一'), runTool('thread-p2', '并行二')]);

    const p1 = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-p1' }));
    const p2 = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-p2' }));
    expect(p1.join('\n')).toContain('并行一');
    expect(p1.join('\n')).not.toContain('并行二');
    expect(p2.join('\n')).toContain('并行二');
    expect(p2.join('\n')).not.toContain('并行一');
  });

  it('header.origin 仅接受官方枚举值，普通会话不写入来源', () => {
    resetDshAgentFacades();
    expect(normalizeDshSessionOrigin('subagent')).toBe('subagent');
    expect(normalizeDshSessionOrigin('side')).toBe('side');
    expect(normalizeDshSessionOrigin('rewind')).toBe('rewind');
    expect(normalizeDshSessionOrigin('other')).toBeUndefined();
    expect(normalizeDshSessionOrigin(undefined)).toBeUndefined();
    const normal = getDshAgentFacade('thread-origin-normal', 'D:/ws');
    expect(normal.session.header).toEqual({ id: 'thread-origin-normal', cwd: 'D:/ws' });
    const invalid = getDshAgentFacade('thread-origin-invalid', null, 'bogus' as never);
    expect(invalid.session.header.origin).toBeUndefined();
  });

  it('子代理会话 header.origin 标记为 subagent 且重复获取保持稳定', () => {
    resetDshAgentFacades();
    const child = getDshAgentFacade('thread-origin-child', 'D:/ws', 'subagent');
    expect(child.session.header.origin).toBe('subagent');
    expect(child.session.header.origin === 'subagent').toBe(true);
    const same = getDshAgentFacade('thread-origin-child', null);
    expect(same).toBe(child);
    expect(same.session.header.origin).toBe('subagent');
  });
});

afterEach(() => {
  configureDshSessionCwdResolver(() => null);
  resetDshAgentFacades();
});

describe('dshSessionCompat 门面会话官方 Session 契约', () => {
  afterEach(() => {
    configureDshSessionEventBroadcaster(null);
    resetDshAgentFacades();
    clearHookAdditionalContext();
  });

  it('append 分配连续 seq/time 并支持 snapshotEvents/eventAt/ownEvents 回读', () => {
    const facade = getDshAgentFacade('thread-log', 'D:/workspace');
    const session = facade.session;
    const first = session.append('todo/write', { todos: [{ content: 'A', status: 'pending' }] });
    const second = session.append('custom/event', { value: 1 });
    expect(first.seq).toBe(0);
    expect(second.seq).toBe(1);
    expect(typeof first.time).toBe('number');
    expect(session.seq).toBe(2);
    expect(session.inheritedEventCount).toBe(0);
    expect(session.snapshotEvents().map((event) => event.seq)).toEqual([0, 1]);
    expect(session.snapshotEvents(1, 2).map((event) => event.seq)).toEqual([1]);
    expect(session.eventAt(0)?.type).toBe('todo/write');
    expect(session.eventAt(2)).toBeUndefined();
    expect(session.ownEvents().map((event) => event.seq)).toEqual([0, 1]);
    expect(session.isOwnSeq(0)).toBe(true);
    expect(session.isOwnSeq(2)).toBe(false);
  });

  it('插件 session.append 同步广播 session/event 且上下文投影保持生效', () => {
    const broadcasts: Array<{ sessionId: string; type: string; seq: number }> = [];
    configureDshSessionEventBroadcaster((session, event) => {
      broadcasts.push({ sessionId: session.id, type: event.type, seq: event.seq });
    });
    const facade = getDshAgentFacade('thread-bc');
    facade.session.append('custom/event', { x: 1 });
    expect(broadcasts).toEqual([{ sessionId: 'thread-bc', type: 'custom/event', seq: 0 }]);
    const contexts = takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-bc' }));
    expect(contexts[0]).toContain('【插件事件 custom/event】');
  });

  it('surface/requestHeader/toolHistory/deriveMessages 提供完整读取面', () => {
    const facade = getDshAgentFacade('thread-surface');
    const session = facade.session;
    expect(session.requestHeader()).toBeUndefined();
    expect(session.requestContext()).toBeUndefined();
    expect(session.toolHistory()).toEqual({ tools: [], updates: [] });
    expect(session.surface.nodes).toEqual([]);
    expect(session.deriveMessages()).toEqual([]);
    session.append('request/header', { header: { config: { provider: 'p', model: 'm' } } });
    session.append('request/context', { provider: 'p', model: 'm', contextWindow: 128000 });
    expect(session.requestHeader()).toEqual({ config: { provider: 'p', model: 'm' } });
    expect(session.requestContext()).toEqual({
      provider: 'p',
      model: 'm',
      contextWindow: 128000,
    });
  });
});
