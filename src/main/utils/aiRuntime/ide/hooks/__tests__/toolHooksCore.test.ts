/**
 * 工具钩子接线内核单测。
 */

import { parseHooksConfig } from '../hooksConfigCore';
import type { HookExecOutcome, HookExecutor } from '../hooksRunCore';
import { appendHookNotes, createToolHookRuntime } from '../toolHooksCore';

/** 构造执行结果 */
function outcome(partial: Partial<HookExecOutcome>): HookExecOutcome {
  return { stdout: '', stderr: '', exitCode: 0, timedOut: false, ...partial };
}

/** 构造配置 */
function configOf(hooks: unknown[]) {
  return parseHooksConfig({ hooks }).config;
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

describe('createToolHookRuntime', () => {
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

  it('附加上下文不注入工具结果，记录丢弃原因', async () => {
    const logs: Array<{ message: string; data?: Record<string, unknown> }> = [];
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
      log: (message, data) => logs.push({ message, data }),
    });
    const wrapped = runtime!.wrap({ write_file: { execute: async () => 'written' } }) as Record<
      string,
      { execute: (input: unknown) => Promise<unknown> }
    >;
    await expect(wrapped.write_file.execute({})).resolves.toBe('written\n\n[hook] post ok');
    const discarded = logs.filter((item) => item.message === 'hook additional context discarded');
    expect(discarded.map((item) => item.data?.phase)).toEqual(['pre-tool', 'post-tool']);
    expect(discarded[0].data?.additionalContext).toEqual(['额外规则']);
  });
});
