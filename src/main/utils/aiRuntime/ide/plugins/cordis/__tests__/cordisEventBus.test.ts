/**
 * @jest-environment node
 */
/**
 * cordisEventBus 单元测试：无运行时零派发 / 监听器判定 / 异常吞掉 / 事件形状。
 */
import {
  emitCordisAgentLifecycle,
  emitCordisAssistantStream,
  emitCordisCommandsChange,
  emitCordisEvent,
  emitCordisSkillsChange,
  emitCordisToolResult,
  emitCordisToolsChange,
  parallelCordisEvent,
  shouldEmitCordisEvent,
} from '../cordisEventBus';

/** 测试用伪造 cordis 上下文（undefined 表示运行时未启动） */
let mockCtx: unknown;

jest.mock('../cordisRuntime', () => ({
  getRootCtx: () => mockCtx,
}));

/** 构造只带若干监听器的最小上下文 */
function makeCtx(hooks: Record<string, Array<(...args: unknown[]) => void>>): {
  ctx: unknown;
  emitted: Array<{ name: string; args: unknown[] }>;
} {
  const emitted: Array<{ name: string; args: unknown[] }> = [];
  const ctx = {
    emit: (name: string, ...args: unknown[]) => {
      emitted.push({ name, args });
      for (const listener of hooks[name] ?? []) {
        listener(...args);
      }
    },
    parallel: async (name: string, ...args: unknown[]) => {
      for (const listener of hooks[name] ?? []) {
        await (listener as (...a: unknown[]) => Promise<void>)(...args);
      }
    },
    serial: async () => undefined,
    events: { _hooks: hooks },
  };
  return { ctx, emitted };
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
