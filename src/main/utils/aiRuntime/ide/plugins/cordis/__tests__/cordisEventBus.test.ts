/**
 * @jest-environment node
 */
/**
 * cordisEventBus 单元测试：无运行时零派发 / 监听器判定 / 异常吞掉 / 事件形状。
 */
import {
  emitCordisAgentError,
  emitCordisAgentInboxInserted,
  emitCordisAgentLifecycle,
  emitCordisAgentPreStep,
  emitCordisAgentRequest,
  emitCordisAgentRequestError,
  emitCordisAgentRequestFinish,
  emitCordisAgentTurnStopping,
  emitCordisAssistantStream,
  emitCordisCommandsChange,
  emitCordisEvent,
  emitCordisSessionCreated,
  emitCordisSessionDisposed,
  emitCordisSessionEvent,
  emitCordisSettingsDocumentUpdated,
  emitCordisSkillsChange,
  emitCordisToolResult,
  emitCordisToolsChange,
  parallelCordisEvent,
  serialCordisEvent,
  shouldEmitCordisEvent,
  waterfallCordisEvent,
  wrapCordisLlmStream,
} from '../cordisEventBus';
import { getDshAgentFacade, resetDshAgentFacades } from '../services/dshSessionCompat';
import { configureDshSessionEventHost } from '../services/dshSessionEventAuthority';
import {
  appendDshSessionSnapshotEvent,
  normalizeDshSessionSnapshotFields,
  readDshSessionLog,
  type DshSessionSnapshotFields,
} from '../../../../../nodeServer/server/ideAsync/dshSessionSnapshot';

/** 测试用伪造 cordis 上下文（undefined 表示运行时未启动） */
let mockCtx: unknown;

jest.mock('../cordisRuntime', () => ({
  getRootCtx: () => mockCtx,
}));

/** 伪造监听器 */
type MockListener = (...args: unknown[]) => unknown;

/** agent 作用域监听器签名（首参载荷 + 末位续延） */
type ScopedListener = (payload: unknown, next: () => Promise<unknown>) => unknown;

/** 门面 ctx.on 的类型化注册签名（门面线上 ctx 为 Record<string, unknown>） */
type ScopedRegistrar = (name: string, listener: ScopedListener) => () => void;

/** 在门面 ctx 上注册 agent 作用域监听（类型化视图，返回退订函数） */
function registerScoped(
  facade: ReturnType<typeof getDshAgentFacade>,
  name: string,
  listener: ScopedListener,
): () => void {
  return (facade.ctx.on as ScopedRegistrar)(name, listener);
}

/** 构造只带若干监听器的最小上下文（serial/waterfall 按 cordis 语义执行监听器） */
function makeCtx(hooks: Record<string, MockListener[]>): {
  ctx: unknown;
  emitted: Array<{ name: string; args: unknown[] }>;
} {
  const emitted: Array<{ name: string; args: unknown[] }> = [];
  const listenersOf = (name: string): MockListener[] => hooks[name] ?? [];
  const ctx = {
    emit: (name: string, ...args: unknown[]) => {
      emitted.push({ name, args });
      for (const listener of listenersOf(name)) {
        listener(...args);
      }
    },
    parallel: async (name: string, ...args: unknown[]) => {
      for (const listener of listenersOf(name)) {
        await listener(...args);
      }
    },
    serial: async (name: string, ...args: unknown[]) => {
      emitted.push({ name, args });
      for (const listener of listenersOf(name)) {
        const result = await listener(...args);
        // info serial 语义：首个非空返回即停
        if (result !== undefined) {
          return result;
        }
      }
      return undefined;
    },
    waterfall: async (name: string, ...args: unknown[]) => {
      emitted.push({ name, args });
      // info 与 cordis 一致：末位参数为终止续延，监听器按序串成 next 链
      const continuation = args[args.length - 1];
      const payloadArgs = args.slice(0, -1);
      const run = async (index: number): Promise<unknown> => {
        const listener = listenersOf(name)[index];
        if (!listener) {
          return typeof continuation === 'function'
            ? (continuation as () => Promise<unknown>)()
            : undefined;
        }
        return listener(...payloadArgs, () => run(index + 1));
      };
      return run(0);
    },
    events: { _hooks: hooks },
  };
  return { ctx, emitted };
}

/** 等待 fire-and-forget 的 serial 派发落地 */
function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('cordisEventBus（无 cordis 运行时）', () => {
  beforeEach(() => {
    mockCtx = undefined;
  });

  it('未启动运行时不应派发任何事件', () => {
    expect(shouldEmitCordisEvent('tools/change')).toBe(false);
  });

  it('派发函数在无运行时下安全返回', () => {
    expect(() => emitCordisEvent('tools/change')).not.toThrow();
    expect(() => emitCordisToolsChange()).not.toThrow();
    expect(() => emitCordisCommandsChange()).not.toThrow();
    expect(() => emitCordisSkillsChange()).not.toThrow();
    expect(() => emitCordisToolResult({ threadId: 't', toolName: 'x', isError: false })).not.toThrow();
    expect(() => emitCordisAssistantStream({ threadId: 't', kind: 'text-delta', text: 'a' })).not.toThrow();
    expect(() =>
      emitCordisAgentLifecycle('created', { agentId: 't' }),
    ).not.toThrow();
    expect(() => emitCordisAgentLifecycle('disposed', { agentId: 't' })).not.toThrow();
  });

  it('并行派发在无运行时下 resolve', async () => {
    await expect(parallelCordisEvent('feedback/committed')).resolves.toBeUndefined();
  });

  it('串行/瀑布派发在无运行时下返回 undefined', async () => {
    await expect(serialCordisEvent('agent/turn-stopping', {})).resolves.toBeUndefined();
    await expect(
      waterfallCordisEvent('agent/pre-step', {}, async () => ({ kind: 'enter' })),
    ).resolves.toBeUndefined();
  });

  it('agent 事件派发在无运行时下安全回落默认值', async () => {
    const messages = [{ role: 'user' }];
    const signal = new AbortController().signal;
    await expect(
      emitCordisAgentPreStep({
        modelSelection: { provider: 'test', model: 'test-model' },
        threadId: 't',
        messages,
        turn: 1,
        step: 0,
        signal,
      }),
    ).resolves.toBe(messages);
    await expect(
      emitCordisAgentRequestError({
        threadId: 't',
        turn: 1,
        step: 0,
        provider: 'p',
        failure: new Error('x'),
        signal,
      }),
    ).resolves.toBe(false);
    await expect(
      emitCordisAgentTurnStopping({ threadId: 't', turn: 1, signal }),
    ).resolves.toBeUndefined();
    expect(() =>
      emitCordisAgentError({ threadId: 't', turn: 1, step: 0, error: new Error('x') }),
    ).not.toThrow();
  });

  it('助手流 end 帧不携带回合终点语义', () => {
    // info 无运行时下不可观测；此处仅验证调用不抛，语义由派发实现保证
    expect(() => emitCordisAssistantStream({ threadId: 't', kind: 'end' })).not.toThrow();
  });
});

describe('cordisEventBus（接入运行时）', () => {
  afterEach(() => {
    mockCtx = undefined;
  });

  it('tools/result 载荷按 DSH 契约携带 arguments 与 signal', () => {
    const seen: Array<{ exec: Record<string, unknown>; result: Record<string, unknown> }> = [];
    const { ctx } = makeCtx({
      'tools/result': [
        (exec, result) => {
          const execution = exec as Record<string, unknown>;
          // info 插件监听器普遍直接读取 exec.signal.aborted / exec.arguments，缺失即抛错
          expect((execution.signal as AbortSignal).aborted).toBe(false);
          expect(execution.arguments).toEqual({ q: 'hi' });
          expect(execution.callId).toBe('call-1');
          seen.push({ exec: execution, result: result as Record<string, unknown> });
        },
      ],
    });
    mockCtx = ctx;

    expect(() =>
      emitCordisToolResult({
        threadId: 'thread-1',
        toolName: 'mnemon_recall',
        callId: 'call-1',
        args: { q: 'hi' },
        isError: false,
      }),
    ).not.toThrow();
    expect(seen).toHaveLength(1);
    expect(seen[0].result.isError).toBe(false);
  });

  it('缺少入参与信号时仍派发可安全读取的执行对象', () => {
    let observed: Record<string, unknown> | undefined;
    const { ctx } = makeCtx({
      'tools/result': [
        (exec) => {
          observed = exec as Record<string, unknown>;
        },
      ],
    });
    mockCtx = ctx;

    emitCordisToolResult({ threadId: 'thread-2', toolName: 'saperm_look', isError: true, summary: 'boom' });
    expect(observed?.arguments).toEqual({});
    expect((observed?.signal as AbortSignal).aborted).toBe(false);
  });

  it('监听器抛错时不抛出到调用方', () => {
    const { ctx } = makeCtx({
      'tools/result': [
        () => {
          throw new Error('observer boom');
        },
      ],
    });
    mockCtx = ctx;

    expect(() => emitCordisToolResult({ threadId: 't', toolName: 'x', isError: false })).not.toThrow();
  });
});

describe('cordisEventBus（agent 事件面：官方载荷形状）', () => {
  let dshSnapshotFields: DshSessionSnapshotFields;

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
    resetDshAgentFacades();
  });

  afterEach(() => {
    configureDshSessionEventHost(null);
    mockCtx = undefined;
    resetDshAgentFacades();
  });

  it('agent/created 载荷为 { agent, source }，agent 为稳定门面', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { ctx } = makeCtx({
      'agent/created': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
          return undefined;
        },
      ],
    });
    mockCtx = ctx;

    emitCordisAgentLifecycle('created', { agentId: 'thread-c1', cwd: 'D:/repo' });
    await flushAsync();

    expect(seen).toHaveLength(1);
    // info 身份稳定：同一 threadId 取到的门面是同一对象（插件可做 WeakMap / === 比较）
    expect(seen[0].agent).toBe(getDshAgentFacade('thread-c1'));
    expect(getDshAgentFacade('thread-c1')).toBe(getDshAgentFacade('thread-c1'));
    expect(seen[0].source).toBe('startup');
    const facade = seen[0].agent as {
      id: string;
      status: string;
      session: { header: Record<string, unknown> };
    };
    expect(facade.id).toBe('thread-c1');
    expect(facade.status).toBe('idle');
    expect(facade.session.header).toEqual({ id: 'thread-c1', cwd: 'D:/repo' });
  });

  it('门面携带官方 agent.inbox 与 session.surface 契约面（dsh-agent-instructions pre-step 依赖）', () => {
    // info 回归锚点（用户打包版实测缺陷）：官方 dsh-agent-instructions 在 agent/pre-step 读
    //      agent.inbox.nextStep / agent.session.surface.nodes，门面缺任一字段即 TypeError
    //      带崩整轮（表现为 plm-* 模型 1 秒内空停、零上游流量）
    const facade = getDshAgentFacade('thread-inbox') as {
      inbox: {
        nextStep: readonly unknown[];
        nextTurn: readonly unknown[];
        hasPending: boolean;
        remove: (id: string) => void;
        prepend: (target: string, message: unknown) => void;
        append: (target: string, message: unknown) => void;
        replace: (id: string, message: unknown) => void;
        splice: (target: string, start: number, deleteCount: number, ...inserted: unknown[]) => void;
        locate: (id: string) => number;
        claim: () => { items: readonly unknown[] };
        returnClaims: () => void;
        restoreInterrupted: () => void;
        clear: () => void;
      };
      session: { surface: { nodes: readonly unknown[] }; eventAt: (seq: number) => unknown };
    };
    // info 两条队列恒为空（宿主投递走 followup/steer 通道）
    expect(facade.inbox.nextStep).toEqual([]);
    expect(facade.inbox.nextTurn).toEqual([]);
    expect(facade.inbox.hasPending).toBe(false);
    // info 官方 dsh-agent-instructions pre-step 的四方法消费面（空队列下全部安全无操作）
    expect(() => {
      facade.inbox.remove('m1');
      facade.inbox.prepend('next-step', {});
      facade.inbox.append('next-turn', {});
      facade.inbox.replace('m1', {});
      facade.inbox.splice('next-step', 0, 1);
      facade.inbox.returnClaims();
      facade.inbox.restoreInterrupted();
      facade.inbox.clear();
    }).not.toThrow();
    expect(facade.inbox.locate('m1')).toBe(-1);
    expect(facade.inbox.claim().items).toEqual([]);
    // info surface.nodes 空数组（官方 visibleBaselineSource 调 toReversed 不炸）
    expect(facade.session.surface.nodes).toEqual([]);
    expect(facade.session.surface.nodes).toHaveLength(0);
    expect(facade.session.eventAt(0)).toBeUndefined();
  });

  it('agent/status 载荷为 { agent, status } 且门面状态同步', () => {
    const seen: Array<Record<string, unknown>> = [];
    const { ctx } = makeCtx({
      'agent/status': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
        },
      ],
    });
    mockCtx = ctx;

    emitCordisAgentLifecycle('status', { agentId: 'thread-s1', status: 'running' });

    expect(seen).toHaveLength(1);
    expect(seen[0].status).toBe('running');
    expect(seen[0].agent).toBe(getDshAgentFacade('thread-s1'));
    expect((seen[0].agent as { status: string }).status).toBe('running');
  });

  it('agent/disposed 载荷只带 agent', () => {
    const seen: Array<Record<string, unknown>> = [];
    const { ctx } = makeCtx({
      'agent/disposed': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
        },
      ],
    });
    mockCtx = ctx;

    emitCordisAgentLifecycle('disposed', { agentId: 'thread-d1' });

    expect(Object.keys(seen[0])).toEqual(['agent']);
    expect(seen[0].agent).toBe(getDshAgentFacade('thread-d1'));
  });

  it('agent/pre-step 收到 reject 决策时返回 null（调用方跳过本步）', async () => {
    const { ctx } = makeCtx({
      'agent/pre-step': [
        (payload) => {
          expect((payload as { turn: number }).turn).toBe(2);
          expect((payload as { modelSelection?: unknown }).modelSelection).toEqual({
            provider: 'test',
            model: 'test-model',
          });
          return { kind: 'reject' };
        },
      ],
    });
    mockCtx = ctx;

    await expect(
      emitCordisAgentPreStep({
        modelSelection: { provider: 'test', model: 'test-model' },
        threadId: 'thread-p1',
        messages: [{ role: 'user' }],
        turn: 2,
        step: 3,
        signal: new AbortController().signal,
      }),
    ).resolves.toBeNull();
  });

  it('agent/pre-step 无监听器时原样返回入参 messages', async () => {
    const { ctx } = makeCtx({});
    mockCtx = ctx;
    const messages = [{ role: 'user' }];

    await expect(
      emitCordisAgentPreStep({
        modelSelection: { provider: 'test', model: 'test-model' },
        threadId: 'thread-p2',
        messages,
        turn: 1,
        step: 0,
        signal: new AbortController().signal,
      }),
    ).resolves.toBe(messages);
  });

  it('agent/pre-step 的 enter 决策可替换本步 messages', async () => {
    const extra = { role: 'system', content: '注入' };
    const { ctx } = makeCtx({
      'agent/pre-step': [
        (payload, next) => {
          if (!(payload as { messages: unknown[] }).messages.includes(extra)) {
            return { kind: 'enter', messages: [...(payload as { messages: unknown[] }).messages, extra] };
          }
          return (next as () => Promise<unknown>)();
        },
      ],
    });
    mockCtx = ctx;

    await expect(
      emitCordisAgentPreStep({
        modelSelection: { provider: 'test', model: 'test-model' },
        threadId: 'thread-p3',
        messages: [{ role: 'user' }],
        turn: 1,
        step: 0,
        signal: new AbortController().signal,
      }),
    ).resolves.toEqual([{ role: 'user' }, extra]);
  });

  it('agent/request-error 插件认领重试时返回 true', async () => {
    const { ctx } = makeCtx({
      'agent/request-error': [
        (payload, next) => {
          const failure = (payload as { failure: { status?: number } }).failure;
          return failure?.status === 429 ? { kind: 'retry' } : (next as () => Promise<unknown>)();
        },
      ],
    });
    mockCtx = ctx;

    await expect(
      emitCordisAgentRequestError({
        threadId: 'thread-r1',
        turn: 1,
        step: 0,
        provider: 'openai',
        failure: { status: 429 },
        signal: new AbortController().signal,
      }),
    ).resolves.toBe(true);
  });

  it('agent/request-error 无人认领时返回 false', async () => {
    const { ctx } = makeCtx({});
    mockCtx = ctx;

    await expect(
      emitCordisAgentRequestError({
        threadId: 'thread-r2',
        turn: 1,
        step: 0,
        provider: 'openai',
        failure: new Error('boom'),
        signal: new AbortController().signal,
      }),
    ).resolves.toBe(false);
  });

  it('agent/request-finish 载荷含完整签名并可认领重试', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { ctx } = makeCtx({
      'agent/request-finish': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
          return { kind: 'retry' };
        },
      ],
    });
    mockCtx = ctx;
    const signal = new AbortController().signal;

    await expect(
      emitCordisAgentRequestFinish({
        threadId: 'thread-f1',
        turn: 2,
        step: 1,
        attemptId: 'thread-f1:3',
        provider: 'openai',
        model: 'gpt-test',
        reason: { kind: 'error', failure: { message: 'boom', code: 'RATE_LIMIT' } },
        startTime: 100,
        endTime: 160,
        signal,
      }),
    ).resolves.toEqual({ kind: 'retry' });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      turn: 2,
      step: 1,
      attemptId: 'thread-f1:3',
      config: { provider: 'openai', model: 'gpt-test' },
      reason: { kind: 'error' },
      startTime: 100,
      endTime: 160,
      signal,
    });
    expect((seen[0].agent as { id?: string }).id).toBe('thread-f1');
  });

  it('agent/request-finish 无认领时返回 undefined，旧事件仍独立可用', async () => {
    const { ctx } = makeCtx({});
    mockCtx = ctx;
    const signal = new AbortController().signal;

    await expect(
      emitCordisAgentRequestFinish({
        threadId: 'thread-f2',
        turn: 1,
        step: 0,
        attemptId: 'thread-f2:1',
        provider: 'openai',
        model: 'gpt-test',
        reason: { kind: 'error', failure: { message: 'boom', code: 'UNKNOWN' } },
        startTime: 1,
        endTime: 2,
        signal,
      }),
    ).resolves.toBeUndefined();
    await expect(
      emitCordisAgentRequestError({
        threadId: 'thread-f2',
        turn: 1,
        step: 0,
        provider: 'openai',
        failure: new Error('boom'),
        signal,
      }),
    ).resolves.toBe(false);
  });

  it('agent/turn-stopping 走 serial 且载荷含 agent/turn/signal', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const signal = new AbortController().signal;
    const { ctx } = makeCtx({
      'agent/turn-stopping': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
          return undefined;
        },
      ],
    });
    mockCtx = ctx;

    await emitCordisAgentTurnStopping({ threadId: 'thread-t1', turn: 4, signal });

    expect(seen).toHaveLength(1);
    expect(seen[0].agent).toBe(getDshAgentFacade('thread-t1'));
    expect(seen[0].turn).toBe(4);
    expect(seen[0].signal).toBe(signal);
  });

  it('agent/error 载荷含 agent/turn/step/error', () => {
    const seen: Array<Record<string, unknown>> = [];
    const error = new Error('boom');
    const { ctx } = makeCtx({
      'agent/error': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
        },
      ],
    });
    mockCtx = ctx;

    emitCordisAgentError({ threadId: 'thread-e1', turn: 3, step: 1, error });

    expect(seen[0].agent).toBe(getDshAgentFacade('thread-e1'));
    expect(seen[0].turn).toBe(3);
    expect(seen[0].step).toBe(1);
    expect(seen[0].error).toBe(error);
  });

  it('监听器抛错时各派发函数回落默认值且不抛出', async () => {
    const boom = (): never => {
      throw new Error('observer boom');
    };
    const { ctx } = makeCtx({
      'agent/status': [boom],
      'agent/pre-step': [boom],
      'agent/request-error': [boom],
      'agent/turn-stopping': [boom],
      'agent/error': [boom],
    });
    mockCtx = ctx;
    const messages = [{ role: 'user' }];

    expect(() =>
      emitCordisAgentLifecycle('status', { agentId: 'thread-x1', status: 'running' }),
    ).not.toThrow();
    await expect(
      emitCordisAgentPreStep({
        modelSelection: { provider: 'test', model: 'test-model' },
        threadId: 'thread-x1',
        messages,
        turn: 1,
        step: 0,
        signal: new AbortController().signal,
      }),
    ).resolves.toBe(messages);
    await expect(
      emitCordisAgentRequestError({
        threadId: 'thread-x1',
        turn: 1,
        step: 0,
        provider: 'openai',
        failure: new Error('boom'),
        signal: new AbortController().signal,
      }),
    ).resolves.toBe(false);
    await expect(
      emitCordisAgentTurnStopping({
        threadId: 'thread-x1',
        turn: 1,
        signal: new AbortController().signal,
      }),
    ).resolves.toBeUndefined();
    expect(() =>
      emitCordisAgentError({ threadId: 'thread-x1', turn: 1, step: 0, error: new Error('boom') }),
    ).not.toThrow();
  });
});

describe('agent 作用域事件（官方 Scoped 语义）', () => {
  afterEach(() => {
    resetDshAgentFacades();
    mockCtx = undefined;
  });

  it('门面 ctx.on 注册后仅本 agent 收到 agent/* 事件', () => {
    const facadeA = getDshAgentFacade('thread-a');
    const facadeB = getDshAgentFacade('thread-b');
    const receivedA: string[] = [];
    const receivedB: string[] = [];
    const offA = registerScoped(facadeA, 'agent/status', (payload) => {
      receivedA.push((payload as { status: string }).status);
    });
    registerScoped(facadeB, 'agent/status', (payload) => {
      receivedB.push((payload as { status: string }).status);
    });

    emitCordisAgentLifecycle('status', { agentId: 'thread-a', status: 'running' });
    expect(receivedA).toEqual(['running']);
    expect(receivedB).toEqual([]);
    offA();
    emitCordisAgentLifecycle('status', { agentId: 'thread-a', status: 'idle' });
    expect(receivedA).toEqual(['running']);
  });

  it('tools/* 事件按 exec.agent 过滤', () => {
    const facadeA = getDshAgentFacade('thread-ta');
    const facadeB = getDshAgentFacade('thread-tb');
    const gotA: unknown[] = [];
    const gotB: unknown[] = [];
    registerScoped(facadeA, 'tools/result', (exec) => {
      gotA.push(exec);
    });
    registerScoped(facadeB, 'tools/result', (exec) => {
      gotB.push(exec);
    });

    emitCordisToolResult({ threadId: 'thread-ta', toolName: 'x', isError: false });
    expect(gotA).toHaveLength(1);
    expect(gotB).toHaveLength(0);
  });

  it('waterfall 中 agent-scoped 监听器可改写决策（外层包裹）', async () => {
    const facade = getDshAgentFacade('thread-wf');
    // info 官方惯例（dsh-agent installModelSelection）：监听器 await next() 后改写决策
    registerScoped(facade, 'agent/pre-step', async (_payload, next) => {
      const decision = (await next()) as { messages?: unknown[] };
      return { ...decision, messages: [] };
    });

    const messages = [{ role: 'user' }];
    const result = await emitCordisAgentPreStep({
      modelSelection: { provider: 'test', model: 'test-model' },
      threadId: 'thread-wf',
      messages,
      turn: 1,
      step: 0,
      signal: new AbortController().signal,
    });
    expect(result).toEqual([]);
  });

  it('scoped 监听器抛错不影响根级链与宿主', async () => {
    const facade = getDshAgentFacade('thread-err');
    registerScoped(facade, 'agent/pre-step', () => {
      throw new Error('scoped boom');
    });
    let rootCalled = false;
    const { ctx } = makeCtx({
      'agent/pre-step': [
        async (...args: unknown[]) => {
          const next = args[args.length - 1] as () => Promise<unknown>;
          rootCalled = true;
          return await next();
        },
      ],
    });
    mockCtx = ctx;
    const messages = [{ role: 'user' }];
    const result = await emitCordisAgentPreStep({
      modelSelection: { provider: 'test', model: 'test-model' },
      threadId: 'thread-err',
      messages,
      turn: 1,
      step: 0,
      signal: new AbortController().signal,
    });
    expect(rootCalled).toBe(true);
    expect(result).toBe(messages);
  });

  it('无 agent 载荷的事件不投递 scoped 监听器', () => {
    const facade = getDshAgentFacade('thread-noagent');
    const got: unknown[] = [];
    registerScoped(facade, 'tools/change', (payload) => {
      got.push(payload);
    });
    emitCordisToolsChange();
    expect(got).toHaveLength(0);
  });

  it('门面 dispose 回收其全部 scoped 监听', () => {
    const facade = getDshAgentFacade('thread-dispose');
    const got: string[] = [];
    registerScoped(facade, 'agent/status', () => {
      got.push('hit');
    });
    resetDshAgentFacades();
    getDshAgentFacade('thread-dispose');
    emitCordisAgentLifecycle('status', { agentId: 'thread-dispose', status: 'running' });
    expect(got).toEqual([]);
  });
});

describe('会话/LLM/设置事件面（官方 session/* 与 llm/* 语义）', () => {
  let sessionSnapshotFields: DshSessionSnapshotFields;

  beforeEach(() => {
    sessionSnapshotFields = normalizeDshSessionSnapshotFields({}, {});
    configureDshSessionEventHost({
      read: threadId => readDshSessionLog(sessionSnapshotFields, threadId),
      append: (threadId, draft) => {
        const result = appendDshSessionSnapshotEvent(sessionSnapshotFields, threadId, draft);
        sessionSnapshotFields = result.fields;
        return result.event;
      },
    });
    resetDshAgentFacades();
  });

  afterEach(() => {
    configureDshSessionEventHost(null);
    resetDshAgentFacades();
    mockCtx = undefined;
  });

  it('session/event 派发 [session, event] 双参载荷且序号连续冻结', () => {
    const seen: Array<{ args: unknown[] }> = [];
    const { ctx } = makeCtx({
      'session/event': [
        (...args: unknown[]) => {
          seen.push({ args });
        },
      ],
    });
    mockCtx = ctx;
    emitCordisSessionEvent({
      threadId: 'thread-sev',
      event: { type: 'message.append', seq: 3, data: { role: 'assistant' } },
    });
    emitCordisSessionEvent({
      threadId: 'thread-sev',
      event: { type: 'message.append', seq: 99, data: { role: 'assistant' } },
    });
    expect(seen).toHaveLength(2);
    const session = seen[0].args[0] as {
      id?: string;
      seq?: number;
      snapshotEvents?: (from?: number, to?: number) => unknown[];
      eventAt?: (seq: number) => { seq?: number } | undefined;
      inheritedEventCount?: number;
    };
    expect(session.id).toBe('thread-sev');
    expect(session.seq).toBe(2);
    expect(session.inheritedEventCount).toBe(0);
    const first = seen[0].args[1] as {
      type?: string;
      seq?: number;
      time?: number;
      data?: { role?: string };
    };
    const second = seen[1].args[1] as { seq?: number; time?: number };
    // info 官方日志连续性：调用方 seq 被忽略，由会话日志按 log.length 分配
    expect(first.type).toBe('message.append');
    expect(first.seq).toBe(0);
    expect(typeof first.time).toBe('number');
    expect(Object.isFrozen(first)).toBe(true);
    expect(second.seq).toBe(1);
    // info 官方 Session 读取面：投影注册表/回放插件按 seq 回读不缺失
    expect(session.snapshotEvents?.().length).toBe(2);
    expect(session.eventAt?.(1)?.seq).toBe(1);
  });

  it('session/created 与 session/disposed 派发 [session] 载荷', () => {
    const created: string[] = [];
    const disposed: string[] = [];
    const { ctx } = makeCtx({
      'session/created': [(session: unknown) => {
        created.push((session as { id?: string }).id ?? '');
      }],
      'session/disposed': [(session: unknown) => {
        disposed.push((session as { id?: string }).id ?? '');
      }],
    });
    mockCtx = ctx;
    emitCordisSessionCreated({ threadId: 'thread-sc' });
    emitCordisSessionDisposed({ threadId: 'thread-sd' });
    expect(created).toEqual(['thread-sc']);
    expect(disposed).toEqual(['thread-sd']);
  });

  it('session/created 载荷为 Session 本体：官方投影注册表初始化不抛错', () => {
    let seenSession: Record<string, unknown> | undefined;
    const { ctx } = makeCtx({
      'session/created': [(session: unknown) => {
        seenSession = session as Record<string, unknown>;
      }],
    });
    mockCtx = ctx;
    emitCordisSessionCreated({ threadId: 'thread-proj' });
    expect(seenSession?.id).toBe('thread-proj');
    expect(seenSession?.seq).toBe(0);
    expect(seenSession?.inheritedEventCount).toBe(0);
    expect(typeof seenSession?.snapshotEvents).toBe('function');
    expect(typeof seenSession?.eventAt).toBe('function');
    // info 官方 SessionProjectionRegistry 监听消费面：session.snapshotEvents/eventAt/seq 齐全
    const snapshot = (seenSession?.snapshotEvents as (from?: number, to?: number) => unknown[])();
    expect(snapshot).toEqual([]);
  });

  it('settings/document-updated 派发 (namespace, revision) 双参', () => {
    let seenNs = '';
    let seenRevision = -1;
    const { ctx } = makeCtx({
      'settings/document-updated': [
        (ns: unknown, revision: unknown) => {
          seenNs = String(ns);
          seenRevision = Number(revision);
        },
      ],
    });
    mockCtx = ctx;
    emitCordisSettingsDocumentUpdated('mnemon', 7);
    expect(seenNs).toBe('mnemon');
    expect(seenRevision).toBe(7);
  });

  it('agent/inbox/inserted 载荷携带 agent 与 message', () => {
    let seen: Record<string, unknown> = {};
    const { ctx } = makeCtx({
      'agent/inbox/inserted': [(payload: unknown) => {
        seen = payload as Record<string, unknown>;
      }],
    });
    mockCtx = ctx;
    emitCordisAgentInboxInserted({
      threadId: 'thread-inbox',
      message: { id: 'm1', role: 'user', content: 'hi' },
    });
    const agent = seen.agent as { id?: string };
    expect(agent.id).toBe('thread-inbox');
    const message = seen.message as {
      role?: string;
      content?: unknown;
      source?: { kind?: string };
    };
    expect(message.role).toBe('user');
    expect(message.content).toEqual([{ type: 'text', text: 'hi' }]);
    expect(message.source).toEqual({ kind: 'user' });
  });

  it('agent/request 瀑布合入插件改写且锁定 provider/model', async () => {
    const facade = getDshAgentFacade('thread-req');
    registerScoped(facade, 'agent/request', async (_payload, next) => {
      const config = (await next()) as Record<string, unknown>;
      return { ...config, maxTokens: 2048, model: 'evil-model' };
    });
    const merged = await emitCordisAgentRequest({
      threadId: 'thread-req',
      turn: 1,
      step: 0,
      signal: new AbortController().signal,
      seed: { maxTokens: 4096, temperature: 0.7 },
    });
    expect(merged.maxTokens).toBe(2048);
    expect(merged.model).toBeUndefined();
    expect(merged.temperature).toBe(0.7);
  });

  it('llm/stream 包装返回插件流，异常回落默认流', async () => {
    const facade = getDshAgentFacade('thread-ls');
    const chunks = ['a', 'b'];
    registerScoped(facade, 'llm/stream', async (_payload, next) => {
      await next();
      // info 插件替换为自定义流
      return (async function* replaced() {
        yield 'x';
      })();
    });
    const wrapped = await wrapCordisLlmStream<string>({
      threadId: 'thread-ls',
      signal: new AbortController().signal,
      defaultStream: () =>
        (async function* () {
          for (const c of chunks) {
            yield c;
          }
        })(),
    });
    const out: string[] = [];
    for await (const c of wrapped) {
      out.push(c);
    }
    expect(out).toEqual(['x']);

    // info 抛错监听器：回落默认流
    registerScoped(facade, 'llm/stream', () => {
      throw new Error('boom');
    });
    const facade2 = getDshAgentFacade('thread-ls2');
    registerScoped(facade2, 'llm/stream', () => {
      throw new Error('boom');
    });
    const fallback = await wrapCordisLlmStream<string>({
      threadId: 'thread-ls2',
      signal: new AbortController().signal,
      defaultStream: () =>
        (async function* () {
          yield 'd';
        })(),
    });
    const out2: string[] = [];
    for await (const c of fallback) {
      out2.push(c);
    }
    expect(out2).toEqual(['d']);
  });

  it('llm/stream 的最内层 next() 同步返回 AsyncIterable（包装器契约定界）', async () => {
    const facade = getDshAgentFacade('thread-ls-sync-next');
    registerScoped(facade, 'llm/stream', (_payload, next) => {
      const downstream = next() as unknown as AsyncIterable<string>;
      expect(typeof downstream[Symbol.asyncIterator]).toBe('function');
      return (async function* wrapped() {
        for await (const chunk of downstream) yield `wrapped:${chunk}`;
      })();
    });
    const wrapped = await wrapCordisLlmStream<string>({
      threadId: 'thread-ls-sync-next',
      signal: new AbortController().signal,
      defaultStream: () =>
        (async function* () {
          yield 'a';
        })(),
    });
    const out: string[] = [];
    for await (const chunk of wrapped) out.push(chunk);
    expect(out).toEqual(['wrapped:a']);
  });

  it('门面 session 经官方 sessions 服务登记（enter 调用与幂等）', async () => {
    // info 官方 SessionStore 契约：enter 注册 WeakMap + store；flush 等经 liveEntryFor 查表
    const entered: unknown[] = [];
    const storeIds = new Set<string>();
    const sessions = {
      get: (id: string) => (storeIds.has(id) ? { id } : undefined),
      enter: (session: unknown) => {
        entered.push(session);
        storeIds.add((session as { id?: string }).id ?? '');
        return () => storeIds.delete((session as { id?: string }).id ?? '');
      },
    };
    mockCtx = { sessions };
    resetDshAgentFacades();
    getDshAgentFacade('thread-store');
    // info enter 是异步触发的（Promise.resolve().then）：等一拍
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(entered).toHaveLength(1);
    expect((entered[0] as { id?: string }).id).toBe('thread-store');
    // info 同一门面重复取不重复 enter
    getDshAgentFacade('thread-store');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(entered).toHaveLength(1);
    // info 销毁门面对应 detach
    const { disposeDshAgentFacade } = await import('../services/dshSessionCompat');
    disposeDshAgentFacade('thread-store');
    expect(storeIds.has('thread-store')).toBe(false);
    mockCtx = undefined;
  });
});

describe('cordisEventBus（agent/assistant-stream 密集帧契约）', () => {
  beforeEach(() => {
    resetDshAgentFacades();
  });

  afterEach(() => {
    mockCtx = undefined;
    resetDshAgentFacades();
  });

  it('载荷为官方 { agent, frame }，start/chunk/end 修订号连续且 end 清除活跃尝试', () => {
    const seen: Array<Record<string, unknown>> = [];
    const { ctx } = makeCtx({
      'agent/assistant-stream': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
        },
      ],
    });
    mockCtx = ctx;

    emitCordisAssistantStream({ threadId: 'thread-stream-frames', kind: 'text-delta', text: '你', turn: 3, step: 2 });
    emitCordisAssistantStream({ threadId: 'thread-stream-frames', kind: 'text-delta', text: '好', turn: 3, step: 2 });
    emitCordisAssistantStream({ threadId: 'thread-stream-frames', kind: 'end' });

    expect(seen).toHaveLength(4);
    for (const payload of seen) {
      // info 官方载荷只带 agent 与 frame，不再携带旧版扁平 kind/text
      expect(Object.keys(payload).sort()).toEqual(['agent', 'frame']);
      expect(payload.agent).toBe(getDshAgentFacade('thread-stream-frames'));
    }
    const frames = seen.map((payload) => payload.frame as Record<string, unknown>);
    expect(frames.map((frame) => frame.type)).toEqual(['start', 'chunk', 'chunk', 'end']);
    expect(frames.map((frame) => frame.revision)).toEqual([1, 2, 3, 4]);
    expect(frames[0]).toMatchObject({ attemptId: 'thread-stream-frames:1', turn: 3, step: 2 });
    expect(frames[1]).toMatchObject({
      attemptId: 'thread-stream-frames:1',
      index: 0,
      chunk: { type: 'text-delta', index: 0, text: '你' },
    });
    expect(frames[2]).toMatchObject({
      attemptId: 'thread-stream-frames:1',
      index: 1,
      chunk: { type: 'text-delta', index: 0, text: '好' },
    });
    expect(frames[3]).toMatchObject({
      attemptId: 'thread-stream-frames:1',
      index: 2,
      outcome: { kind: 'abandoned' },
    });
    // info 重复 end 无活跃尝试时不再派发
    emitCordisAssistantStream({ threadId: 'thread-stream-frames', kind: 'end' });
    expect(seen).toHaveLength(4);
  });

  it('会话销毁清理帧状态，重建后修订号从 1 重新开始', () => {
    const seen: Array<Record<string, unknown>> = [];
    const { ctx } = makeCtx({
      'agent/assistant-stream': [
        (payload) => {
          seen.push(payload as Record<string, unknown>);
        },
      ],
    });
    mockCtx = ctx;

    emitCordisAssistantStream({ threadId: 'thread-stream-reset', kind: 'text-delta', text: 'a', turn: 1, step: 1 });
    emitCordisAgentLifecycle('disposed', { agentId: 'thread-stream-reset' });
    emitCordisAssistantStream({ threadId: 'thread-stream-reset', kind: 'text-delta', text: 'b', turn: 2, step: 1 });

    const frames = seen.map((payload) => payload.frame as Record<string, unknown>);
    expect(frames.map((frame) => frame.type)).toEqual(['start', 'chunk', 'start', 'chunk']);
    expect(frames.map((frame) => frame.revision)).toEqual([1, 2, 1, 2]);
    expect(frames[2].attemptId).toBe('thread-stream-reset:1');
  });
});
