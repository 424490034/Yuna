/**
 * @jest-environment node
 */
// info DSH 会话兼容层测试：事件只入日志/广播不注入模型上下文、作用域隔离与门面契约。
import path from 'node:path';
import {
  appendDshSessionLogEvent,
  configureDshNativeRegistryPluginLoader,
  configureDshSessionCwdResolver,
  configureDshSessionEventBroadcaster,
  configureDshSessionScopeResolver,
  createDshSessionCompat,
  createDshToolRunContext,
  getDshAgentFacade,
  mountDshAgentGuiPreset,
  mountDshNativeToolRegistry,
  normalizeDshSessionOrigin,
  readDshAgentComposedPreset,
  resetDshAgentFacades,
  runWithDshSessionScope,
} from '../dshSessionCompat';
import { configureDshSessionEventHost } from '../dshSessionEventAuthority';
import {
  appendDshSessionSnapshotEvent,
  normalizeDshSessionSnapshotFields,
  readDshSessionLog,
  type DshSessionSnapshotFields,
} from '../../../../../../nodeServer/server/ideAsync/dshSessionSnapshot';
import {
  buildHookContextScopeKey,
  clearHookAdditionalContext,
  takeHookAdditionalContext,
} from '../../../../hooks/hookContextCore';

/** 每个用例独立的线程快照，门面只通过真实快照适配器读写。 */
let dshSnapshotFields: DshSessionSnapshotFields = normalizeDshSessionSnapshotFields({}, {});

/** 通过官方模块生成的兼容桥调用 appendPluginRecord，验证真实接管入口。 */
function appendPluginRecordThroughBridge(session: object, type: string, data: unknown): number {
  const bridge = (globalThis as unknown as Record<symbol, unknown>)[
    Symbol.for('yuna.dsh.session.append-plugin-record')
  ];
  if (typeof bridge !== 'function') throw new Error('appendPluginRecord bridge unavailable');
  const seq = (bridge as (target: object, eventType: string, eventData: unknown) => number | undefined)(
    session,
    type,
    data,
  );
  if (typeof seq !== 'number') throw new Error('appendPluginRecord bridge did not accept facade session');
  return seq;
}

beforeEach(() => {
  dshSnapshotFields = normalizeDshSessionSnapshotFields({}, {});
  configureDshSessionEventHost({
    read: (threadId) => readDshSessionLog(dshSnapshotFields, threadId),
    append: (threadId, draft) => {
      const result = appendDshSessionSnapshotEvent(dshSnapshotFields, threadId, draft);
      dshSnapshotFields = result.fields;
      return result.event;
    },
  });
});

afterEach(() => {
  configureDshSessionEventHost(null);
  configureDshSessionScopeResolver(() => null);
  configureDshNativeRegistryPluginLoader(null);
  clearHookAdditionalContext();
});

describe('dshSessionCompat', () => {
  it('会话事件只写入日志，不注入模型附加上下文', () => {
    configureDshSessionScopeResolver(() => 'thread-1');
    const session = createDshSessionCompat();
    session.append('todo/write', {
      todos: [
        { content: '写实现', status: 'completed' },
        { content: '跑验证', status: 'in_progress' },
        { content: '补文档', status: 'pending' },
      ],
    });
    session.append('custom/event', { foo: 'bar' });
    const logged = getDshAgentFacade('thread-1', null).session.snapshotEvents();
    expect(logged.map((event) => event.type)).toEqual(['todo/write', 'custom/event']);
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-1' }))).toEqual([]);
  });

  it('宿主追加会话日志事件不进入模型上下文', () => {
    const facade = getDshAgentFacade('thread-host', null);
    appendDshSessionLogEvent(facade, 'tool/ptc-dispatch', {
      name: 'cua_run_code',
      content: '大段工具输出',
    });
    expect(facade.session.eventAt(0)?.type).toBe('tool/ptc-dispatch');
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-host' }))).toEqual([]);
  });

  it('无活动会话时不写入任何门面日志', () => {
    configureDshSessionScopeResolver(() => null);
    createDshSessionCompat().append('todo/write', { todos: [{ content: 'x', status: 'pending' }] });
    expect(getDshAgentFacade('any', null).session.seq).toBe(0);
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'any' }))).toEqual([]);
  });

  it('不同会话作用域各自写入对应会话日志且互不串扰', () => {
    configureDshSessionScopeResolver(() => 'thread-a');
    createDshSessionCompat().append('todo/write', { todos: [{ content: 'A', status: 'pending' }] });
    configureDshSessionScopeResolver(() => 'thread-b');
    createDshSessionCompat().append('todo/write', { todos: [{ content: 'B', status: 'pending' }] });

    const a = getDshAgentFacade('thread-a', null).session.eventAt(0);
    const b = getDshAgentFacade('thread-b', null).session.eventAt(0);
    expect(JSON.stringify(a?.data)).toContain('A');
    expect(JSON.stringify(a?.data)).not.toContain('B');
    expect(JSON.stringify(b?.data)).toContain('B');
    expect(JSON.stringify(b?.data)).not.toContain('A');
  });

  it('工具执行上下文补齐 agent.session 兼容面且事件不注入模型上下文', () => {
    configureDshSessionScopeResolver(() => 'thread-4');
    const ctx = createDshToolRunContext({}) as {
      agent?: { session?: { append?: (type: string, data?: unknown) => void } };
    };
    expect(typeof ctx.agent?.session?.append).toBe('function');
    ctx.agent?.session?.append?.('todo/write', { todos: [{ content: 'T', status: 'completed' }] });
    expect(getDshAgentFacade('thread-4', null).session.eventAt(0)?.type).toBe('todo/write');
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-4' }))).toEqual([]);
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

    const p1 = getDshAgentFacade('thread-p1', null).session.eventAt(0);
    const p2 = getDshAgentFacade('thread-p2', null).session.eventAt(0);
    expect(JSON.stringify(p1?.data)).toContain('并行一');
    expect(JSON.stringify(p1?.data)).not.toContain('并行二');
    expect(JSON.stringify(p2?.data)).toContain('并行二');
    expect(JSON.stringify(p2?.data)).not.toContain('并行一');
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-p1' }))).toEqual([]);
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-p2' }))).toEqual([]);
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

  it('门面 header.cwd 将 folder 身份键还原为真实路径，并在后续调用时升级真实路径', () => {
    resetDshAgentFacades();
    const facade = getDshAgentFacade('thread-cwd-upgrade', 'folder:d:/work/ws');
    expect(facade.session.header.cwd).toBe(path.win32.resolve('d:/work/ws'));
    const upgraded = getDshAgentFacade('thread-cwd-upgrade', 'D:/real-ws');
    expect(upgraded).toBe(facade);
    expect(upgraded.session.header.cwd).toBe('D:/real-ws');
    // info 已有真实路径不会被后续其他值覆盖
    getDshAgentFacade('thread-cwd-upgrade', 'D:/other-ws');
    expect(upgraded.session.header.cwd).toBe('D:/real-ws');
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

  it('插件 session.append 同步广播 session/event 且不注入模型上下文', () => {
    const broadcasts: Array<{ sessionId: string; type: string; seq: number }> = [];
    configureDshSessionEventBroadcaster((session, event) => {
      broadcasts.push({ sessionId: session.id, type: event.type, seq: event.seq });
    });
    const facade = getDshAgentFacade('thread-bc');
    facade.session.append('custom/event', { x: 1 });
    expect(broadcasts).toEqual([{ sessionId: 'thread-bc', type: 'custom/event', seq: 0 }]);
    expect(takeHookAdditionalContext(buildHookContextScopeKey({ threadId: 'thread-bc' }))).toEqual([]);
  });

  it('appendPluginRecord 自动写入 ignorable、广播并隔离表面', () => {
    const published: Array<{ type: string; seq: number; ignorable?: true; batchSeq?: number }> = [];
    configureDshSessionEventBroadcaster((session, event) => {
      published.push({
        type: event.type,
        seq: event.seq,
        ...(event.ignorable === true ? { ignorable: true } : {}),
        batchSeq: session.currentBatchPublication?.seq,
      });
    });
    const facade = getDshAgentFacade('thread-plugin-record');
    const seq = appendPluginRecordThroughBridge(
      facade.session,
      'plugin:test/state',
      { count: 1 },
    );
    expect(seq).toBe(0);
    expect(facade.session.currentBatchPublication).toBeUndefined();
    expect(published).toEqual([
      { type: 'plugin:test/state', seq: 0, ignorable: true, batchSeq: 0 },
    ]);
    expect(facade.session.eventAt(0)).toEqual({
      type: 'plugin:test/state',
      seq: 0,
      time: expect.any(Number),
      data: { count: 1 },
      ignorable: true,
    });
    expect(facade.session.surface.nodes).toEqual([]);
    expect(facade.session.deriveMessages()).toEqual([]);
  });

  it('appendPluginRecord 在同步发布期间拒绝重入写入', () => {
    let reentrantError: unknown;
    configureDshSessionEventBroadcaster((session) => {
      try {
        session.append('plugin:test/reentered', {});
      } catch (error) {
        reentrantError = error;
      }
    });
    const facade = getDshAgentFacade('thread-plugin-reentry');
    const seq = appendPluginRecordThroughBridge(facade.session, 'plugin:test/state', { count: 2 });
    expect(seq).toBe(0);
    expect(reentrantError).toEqual(new Error('dsh-session-append-reentered'));
    expect(facade.session.seq).toBe(1);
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

  it('GUI 预设挂载：无注册表时返回 undefined 且不抛错', async () => {
    const facade = getDshAgentFacade('thread-gui-preset');
    // info 测试环境无根上下文（agentPresets 未绑定）：挂载与读取均安全降级
    await expect(mountDshAgentGuiPreset(facade)).resolves.toBeUndefined();
    expect(readDshAgentComposedPreset(facade)).toBeUndefined();
  });

  it('原生根注册表挂载：ctx 缺 plugin 方法时安全降级返回 false', async () => {
    // info 无 plugin 方法的空 ctx：挂载不可用但不得抛错
    await expect(mountDshNativeToolRegistry('agent-1', {})).resolves.toBe(false);
    // info ctx 缺省（未升级 scope）：同样安全降级
    await expect(mountDshNativeToolRegistry('agent-2', undefined)).resolves.toBe(false);
  });

  it('原生根注册表挂载：经 ctx.plugin 透传官方插件形状且幂等', async () => {
    // info jest 拦截 require 加载不了 ESM 官方包：经加载缝注入官方形状夹具
    //      （与生产加载的官方导出面同形：name/inject/apply）
    const officialApply = () => undefined;
    configureDshNativeRegistryPluginLoader(() => ({
      name: 'native-tool-registry',
      inject: ['tools'],
      apply: officialApply,
    }));
    // info 记录 plugin 调用参数，验证透传官方 {name, inject, apply} 形状
    const pluginCalls: Array<Record<string, unknown>> = [];
    const ctx = {
      plugin: (plugin: unknown) => {
        pluginCalls.push(plugin as Record<string, unknown>);
        return Promise.resolve();
      },
    };
    await expect(mountDshNativeToolRegistry('agent-native', ctx)).resolves.toBe(true);
    expect(pluginCalls).toHaveLength(1);
    const passed = pluginCalls[0] as { name?: unknown; inject?: unknown; apply?: unknown };
    // info 官方 native-tool-registry 插件契约：名称、tools 注入与 apply 安装面
    expect(passed.name).toBe('native-tool-registry');
    expect(Array.isArray(passed.inject)).toBe(true);
    expect(passed.inject as string[]).toContain('tools');
    expect(passed.apply).toBe(officialApply);
    // info 同一 scope ctx 重复挂载幂等：不再触发 ctx.plugin
    await expect(mountDshNativeToolRegistry('agent-native', ctx)).resolves.toBe(true);
    expect(pluginCalls).toHaveLength(1);
  });

  it('原生根注册表挂载：ctx.plugin 拒绝时返回 false 且不抛错', async () => {
    // info scope 已有根注册表时官方 setRoot 抛错：按失败降级
    const ctx = {
      plugin: () => Promise.reject(new Error('scope already has a live root')),
    };
    await expect(mountDshNativeToolRegistry('agent-dup', ctx)).resolves.toBe(false);
  });
});
