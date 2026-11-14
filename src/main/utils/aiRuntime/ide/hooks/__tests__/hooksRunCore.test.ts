/**
 * 钩子执行内核单测。
 */

import { parseHooksConfig } from '../hooksConfigCore';
import { parseHookStdout, runHookEntry, type HookExecOutcome, type HookExecutionPayload } from '../hooksRunCore';

/** 构造执行载荷 */
function makePayload(): HookExecutionPayload {
  return { hook: 'guard', kind: 'pre-tool', toolName: 'write_file', input: { path: 'a' }, sessionId: 't1', workspaceRoot: '/w' };
}

/** 构造执行结果 */
function outcome(partial: Partial<HookExecOutcome>): HookExecOutcome {
  return { stdout: '', stderr: '', exitCode: 0, timedOut: false, ...partial };
}

describe('parseHookStdout', () => {
  it('解析 JSON 结论并裁剪超长字段', () => {
    const parsed = parseHookStdout(JSON.stringify({ allow: false, reason: 'x'.repeat(600), mutatedInput: { a: 1 } }));
    expect(parsed?.result?.allow).toBe(false);
    expect(parsed?.result?.reason).toHaveLength(500);
    expect(parsed?.result?.mutatedInput).toEqual({ a: 1 });
  });

  it('非 JSON 输出转为标注', () => {
    expect(parseHookStdout('lint ok')?.note).toBe('lint ok');
    expect(parseHookStdout('   ')).toBeUndefined();
  });
});

describe('runHookEntry', () => {
  const entry = parseHooksConfig({ hooks: [{ kind: 'pre-tool', command: 'node hook.mjs', name: 'guard' }] }).config.hooks[0];

  it('成功输出结论', async () => {
    const received: string[] = [];
    const result = await runHookEntry({
      entry,
      payload: makePayload(),
      cwd: '/w',
      executor: async (req) => {
        received.push(req.stdin);
        return outcome({ stdout: '{"allow":true,"note":"ok"}' });
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.result?.allow).toBe(true);
    expect(JSON.parse(received[0]).hook).toBe('guard');
  });

  it('非零退出码与超时收敛为错误', async () => {
    const failed = await runHookEntry({
      entry,
      payload: makePayload(),
      cwd: '/w',
      executor: async () => outcome({ exitCode: 2, stderr: 'boom' }),
    });
    expect(failed.error).toContain('退出码 2');
    expect(failed.timedOut).toBeUndefined();
    const timedOut = await runHookEntry({
      entry,
      payload: makePayload(),
      cwd: '/w',
      executor: async () => outcome({ timedOut: true, exitCode: -1 }),
    });
    expect(timedOut.error).toContain('超时');
    expect(timedOut.timedOut).toBe(true);
  });

  it('执行器抛错不向上抛', async () => {
    const result = await runHookEntry({
      entry,
      payload: makePayload(),
      cwd: '/w',
      executor: async () => {
        throw new Error('spawn failed');
      },
    });
    expect(result.error).toBe('spawn failed');
  });
});
