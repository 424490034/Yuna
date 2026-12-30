/**
 * 工具钩子接线内核单测。
 */

import { parseHooksConfig } from '../hooksConfigCore';
import type { HookExecOutcome, HookExecutor } from '../hooksRunCore';
import {
  buildHookContextScopeKey,
  clearHookAdditionalContext,
  takeHookAdditionalContext,
} from '../hookContextCore';
import { appendHookNotes, createToolHookRuntime } from '../toolHooksCore';

/** 测试会话的上下文队列键 */
const CONTEXT_SCOPE_KEY = buildHookContextScopeKey({ threadId: 's' });

/** 构造执行结果 */
function outcome(partial: Partial<HookExecOutcome>): HookExecOutcome {
  return { stdout: '', stderr: '', exitCode: 0, timedOut: false, ...partial };
}

/** 构造配置（可附加失败策略与熔断参数） */
function configOf(hooks: unknown[], extra: Record<string, unknown> = {}) {
  return parseHooksConfig({ hooks, ...extra }).config;
}

describe('appendHookNotes', () => {
  it('字符串结果追加标注块', () => {
    expect(appendHookNotes('ok', ['lint pass'])).toBe('ok\n\n[hook] lint pass');
  });

  it('对象结果写入 hookNotes，空白标注原样返回', () => {
    expect(appendHookNotes({ a: 1 }, ['n'])).toEqual({ a: 1, hookNotes: ['n'] });
    expect(appendHookNotes('ok', [])).toBe('ok');
  });
});

describe('工具钩子有序阶段', () => {
  beforeEach(() => {
    clearHookAdditionalContext();
  });

  it('前置钩子按调用顺序串行，工具执行体可以重叠', async () => {
    /** 阶段事件顺序 */
    const events: string[] = [];
    /** 放行第一个执行体 */
    let releaseFirstBody: () => void = () => {};
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { kind: string; input?: { id?: number } };
      const id = payload.input?.id;
      events.push(`pre-${id}-start`);
      if (id === 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 15));
      }
      events.push(`pre-${id}-end`);
      return outcome({ stdout: '{"allow":true}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'pre-tool', command: 'pre', matcher: '*' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      tool: {
        execute: async (input: unknown) => {
          const id = (input as { id: number }).id;
          events.push(`body-${id}-start`);
          if (id === 1) {
            await new Promise<void>((resolve) => {
              releaseFirstBody = resolve;
            });
          }
          events.push(`body-${id}-end`);
          return id;
        },
      },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    const first = wrapped.tool.execute({ id: 1 });
    const second = wrapped.tool.execute({ id: 2 });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(events).toEqual([
      'pre-1-start',
      'pre-1-end',
      'body-1-start',
      'pre-2-start',
      'pre-2-end',
      'body-2-start',
      'body-2-end',
    ]);
    releaseFirstBody();
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
  });

  it('后置提交按调用顺序串行，后完成的先等待且上下文保持顺序', async () => {
    /** 提交阶段事件顺序 */
    const events: string[] = [];
    /** 放行第一个执行体 */
    let releaseFirstBody: () => void = () => {};
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { kind: string; input?: { id?: number } };
      const id = payload.input?.id;
      events.push(`post-${id}-start`);
      events.push(`post-${id}-end`);
      return outcome({ stdout: JSON.stringify({ additionalContext: `ctx-${String(id)}` }) });
    };
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'post-tool', command: 'post', matcher: '*' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      tool: {
        execute: async (input: unknown) => {
          const id = (input as { id: number }).id;
          events.push(`body-${id}-start`);
          if (id === 1) {
            await new Promise<void>((resolve) => {
              releaseFirstBody = resolve;
            });
          }
          events.push(`body-${id}-end`);
          return id;
        },
      },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    const first = wrapped.tool.execute({ id: 1 });
    const second = wrapped.tool.execute({ id: 2 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).toEqual(['body-1-start', 'body-2-start', 'body-2-end']);
    releaseFirstBody();
    await Promise.all([first, second]);
    expect(events).toEqual([
      'body-1-start',
      'body-2-start',
      'body-2-end',
      'body-1-end',
      'post-1-start',
      'post-1-end',
      'post-2-start',
      'post-2-end',
    ]);
    expect(takeHookAdditionalContext(CONTEXT_SCOPE_KEY)).toEqual(['ctx-1', 'ctx-2']);
  });

  it('排队准备期间取消，后续前置钩子与执行体都不运行', async () => {
    /** 阶段事件顺序 */
    const events: string[] = [];
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { input?: { id?: number } };
      const id = payload.input?.id;
      events.push(`pre-${id}-start`);
      if (id === 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
      }
      events.push(`pre-${id}-end`);
      return outcome({ stdout: '{"allow":true}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'pre-tool', command: 'pre', matcher: '*' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      tool: {
        execute: async (input: unknown) => {
          const id = (input as { id: number }).id;
          events.push(`body-${id}-start`);
          events.push(`body-${id}-end`);
          return id;
        },
      },
    }) as Record<string, {
      execute: (input: unknown, options?: unknown) => Promise<unknown>;
    }>;
    const first = wrapped.tool.execute({ id: 1 });
    const controller = new AbortController();
    const second = wrapped.tool.execute({ id: 2 }, { abortSignal: controller.signal });
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    await expect(first).resolves.toBe(1);
    expect(events).toEqual([
      'pre-1-start',
      'pre-1-end',
      'body-1-start',
      'body-1-end',
    ]);
  });
});

describe('createToolHookRuntime', () => {
  beforeEach(() => {
    clearHookAdditionalContext();
  });

  it('无启用钩子时返回 null', () => {
    const runtime = createToolHookRuntime({
      config: configOf([]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
    });
    expect(runtime).toBeNull();
  });

  it('未审批时跳过钩子但工具照常执行', async () => {
    const calls: string[] = [];
    const executor: HookExecutor = async () => {
      calls.push('hook');
      return outcome({ stdout: '{"allow":false}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => false,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({ path: 'a' })).resolves.toBe('written');
    expect(calls).toEqual([]);
  });

  it('前置钩子拒绝时阻止执行并抛错', async () => {
    const executor: HookExecutor = async () => outcome({ stdout: '{"allow":false,"reason":"secret"}' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'pre-tool', command: 'guard', matcher: '*' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    let executed = false;
    const wrapped = runtime!.wrap({
      write_file: { execute: async () => { executed = true; return 'written'; } },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/blocked tool "write_file"/);
    expect(executed).toBe(false);
  });

  it('前置钩子改写入参与后置钩子追加标注', async () => {
    const seen: unknown[] = [];
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { kind: string };
      return payload.kind === 'pre-tool'
        ? outcome({ stdout: '{"mutatedInput":{"path":"b"}}' })
        : outcome({ stdout: '{"note":"post ok"}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([
        { kind: 'pre-tool', command: 'pre', matcher: 'write_file' },
        { kind: 'post-tool', command: 'post', matcher: 'write_file' },
      ]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      write_file: {
        execute: async (input: unknown) => {
          seen.push(input);
          return 'written';
        },
      },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    await expect(wrapped.write_file.execute({ path: 'a' })).resolves.toBe('written\n\n[hook] post ok');
    expect(seen).toEqual([{ path: 'b' }]);
  });

  it('后置钩子可替换工具结果内容', async () => {
    const executor: HookExecutor = async () => outcome({ stdout: '{"content":"替换后的结果"}' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'post-tool', command: 'rewrite', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toBe('替换后的结果');
  });

  it('后置钩子仅替换内容时保留原始对象其余引用', async () => {
    const original = {
      content: '旧内容',
      details: { lines: 3 },
      isError: false,
    };
    const executor: HookExecutor = async () => outcome({ stdout: '{"content":"新内容"}' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'post-tool', command: 'rewrite', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => original } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    const result = await wrapped.write_file.execute({});
    expect(result).toEqual({
      content: '新内容',
      details: { lines: 3 },
      isError: false,
    });
  });

  it('后置钩子 details 字段与原始详情浅合并', async () => {
    const original = {
      content: '旧内容',
      details: { lines: 3 },
      isError: false,
    };
    const executor: HookExecutor = async () => outcome({ stdout: '{"details":{"added":true}}' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'post-tool', command: 'detail', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => original } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toEqual({
      content: '旧内容',
      details: { lines: 3, added: true },
      isError: false,
    });
  });

  it('后置钩子不得把失败结果改回成功', async () => {
    const original = {
      content: '失败',
      details: { code: 1 },
      isError: true,
    };
    const executor: HookExecutor = async () =>
      outcome({ stdout: '{"content":"改写内容","isError":false}' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'post-tool', command: 'rewrite', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => original } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toEqual({
      content: '改写内容',
      details: { code: 1 },
      isError: true,
    });
  });

  it('后置钩子可把成功结果标记为失败', async () => {
    const executor: HookExecutor = async () => outcome({ stdout: '{"isError":true}' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'post-tool', command: 'fail', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      write_file: { execute: async () => ({ content: 'ok', isError: false }) },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    await expect(wrapped.write_file.execute({})).resolves.toEqual({
      content: 'ok',
      isError: true,
    });
  });

  it('附加上下文进入下一轮队列，后置上下文先于前置上下文', async () => {
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { kind: string };
      return payload.kind === 'pre-tool'
        ? outcome({ stdout: '{"additionalContext":"前置规则"}' })
        : outcome({ stdout: '{"additionalContext":"后置规则"}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([
        { kind: 'pre-tool', command: 'pre', matcher: 'write_file' },
        { kind: 'post-tool', command: 'post', matcher: 'write_file' },
      ]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await wrapped.write_file.execute({});
    expect(takeHookAdditionalContext(CONTEXT_SCOPE_KEY)).toEqual([
      '后置规则',
      '前置规则',
    ]);
    expect(takeHookAdditionalContext(CONTEXT_SCOPE_KEY)).toEqual([]);
  });

  it('钩子异常不阻断工具执行', async () => {
    const executor: HookExecutor = async () => outcome({ exitCode: 3, stderr: 'boom' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toBe('written');
  });

  it('默认 fail-open：前置钩子异常仍放行工具', async () => {
    const executor: HookExecutor = async () => outcome({ exitCode: 2, stderr: 'boom' });
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toBe('written');
  });

  it('fail-safe：前置钩子异常阻断工具并保留原因', async () => {
    let executed = false;
    const executor: HookExecutor = async () => outcome({ exitCode: 2, stderr: 'crash' });
    const runtime = createToolHookRuntime({
      config: configOf(
        [{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }],
        { failurePolicy: 'fail-safe' },
      ),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      write_file: {
        execute: async () => {
          executed = true;
          return 'written';
        },
      },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/fail-safe.*异常/);
    expect(executed).toBe(false);
  });

  it('fail-safe：前置钩子超时阻断并标注超时原因', async () => {
    const executor: HookExecutor = async () => outcome({ timedOut: true, exitCode: -1 });
    const runtime = createToolHookRuntime({
      config: configOf(
        [{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }],
        { failurePolicy: 'fail-safe' },
      ),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/超时/);
  });

  it('fail-safe：前置钩子成功时放行工具', async () => {
    const executor: HookExecutor = async () => outcome({ stdout: '{"status":"ok"}' });
    const runtime = createToolHookRuntime({
      config: configOf(
        [{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }],
        { failurePolicy: 'fail-safe' },
      ),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toBe('written');
  });

  it('连续失败达到阈值后熔断，冷却窗口内跳过钩子并临时放行', async () => {
    let now = 0;
    let calls = 0;
    const executor: HookExecutor = async () => {
      calls += 1;
      return outcome({ exitCode: 1, stderr: 'boom' });
    };
    const runtime = createToolHookRuntime({
      config: configOf(
        [{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }],
        {
          failurePolicy: 'fail-safe',
          circuitBreaker: { failureThreshold: 2, recoveryMs: 1000 },
        },
      ),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
      now: () => now,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/fail-safe/);
    now = 100;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/熔断/);
    now = 200;
    await expect(wrapped.write_file.execute({})).resolves.toContain('熔断');
    expect(calls).toBe(2);
  });

  it('恢复窗口结束后允许重试，成功后复位熔断', async () => {
    let now = 0;
    let shouldFail = true;
    let calls = 0;
    const executor: HookExecutor = async () => {
      calls += 1;
      return shouldFail
        ? outcome({ exitCode: 1, stderr: 'boom' })
        : outcome({ stdout: '{"status":"ok"}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf(
        [{ kind: 'pre-tool', command: 'guard', matcher: 'write_file' }],
        {
          failurePolicy: 'fail-safe',
          circuitBreaker: { failureThreshold: 1, recoveryMs: 1000 },
        },
      ),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
      now: () => now,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/fail-safe/);
    now = 500;
    await expect(wrapped.write_file.execute({})).resolves.toContain('熔断');
    expect(calls).toBe(1);
    now = 1001;
    shouldFail = false;
    await expect(wrapped.write_file.execute({})).resolves.toBe('written');
    expect(calls).toBe(2);
    now = 1002;
    shouldFail = true;
    await expect(wrapped.write_file.execute({})).rejects.toThrow(/fail-safe/);
    expect(calls).toBe(3);
  });

  it('会话结束钩子仅在审批后执行', async () => {
    const calls: string[] = [];
    const executor: HookExecutor = async () => {
      calls.push('end');
      return outcome({ stdout: '{"note":"bye"}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([{ kind: 'session-end', command: 'bye' }]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const result = await runtime!.runSessionEnd();
    expect(calls).toEqual(['end']);
    expect(result.notes).toEqual(['bye']);
  });

  it('附加上下文不注入工具结果，仅进入下一轮队列并可去重', async () => {
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { kind: string };
      return payload.kind === 'pre-tool'
        ? outcome({ stdout: '{"additionalContext":"额外规则"}' })
        : outcome({ stdout: '{"additionalContext":"额外规则","note":"post ok"}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([
        { kind: 'pre-tool', command: 'pre', matcher: 'write_file' },
        { kind: 'post-tool', command: 'post', matcher: 'write_file' },
      ]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toBe('written\n\n[hook] post ok');
    expect(takeHookAdditionalContext(CONTEXT_SCOPE_KEY)).toEqual(['额外规则']);
  });

  it('工具失败时前置附加上下文不下发，后置仍可观察失败', async () => {
    const executor: HookExecutor = async (req) => {
      const payload = JSON.parse(req.stdin) as { kind: string; result?: unknown };
      return payload.kind === 'pre-tool'
        ? outcome({ stdout: '{"additionalContext":"前置规则"}' })
        : outcome({ stdout: '{"additionalContext":"失败规则","note":"observed"}' });
    };
    const runtime = createToolHookRuntime({
      config: configOf([
        { kind: 'pre-tool', command: 'pre', matcher: 'write_file' },
        { kind: 'post-tool', command: 'post', matcher: 'write_file' },
      ]),
      workspaceRoot: '/w',
      sessionId: 's',
      ensureApproved: async () => true,
      executor,
    });
    const wrapped = runtime!.wrap({
      write_file: { execute: async () => { throw new Error('boom'); } },
    }) as Record<string, { execute: (input: unknown) => Promise<unknown> }>;
    await expect(wrapped.write_file.execute({})).rejects.toThrow('boom');
    expect(takeHookAdditionalContext(CONTEXT_SCOPE_KEY)).toEqual(['失败规则']);
  });
});
