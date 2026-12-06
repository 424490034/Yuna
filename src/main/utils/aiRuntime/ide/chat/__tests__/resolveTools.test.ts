// info resolveTools 单测：apply/discard 分派、会话键透传与错误/空结果收敛

import { buildResolveToolSet, type ResolvePendingFn } from '../resolveTools';

/** 取工具 execute（测试用） */
function executeOf(
  toolSet: ReturnType<typeof buildResolveToolSet>,
  name: 'resolve' | 'reject',
): (input: { reason: string }) => Promise<string> {
  return (toolSet[name] as { execute: (input: { reason: string }) => Promise<string> }).execute;
}

describe('resolveTools', () => {
  it('resolve 以 apply 调用 resolvePending 并透传会话键/原因', async () => {
    const calls: unknown[] = [];
    const resolvePending: ResolvePendingFn = (input) => {
      calls.push(input);
      return 'applied: a.ts';
    };
    const tools = buildResolveToolSet({ threadId: 't1', workspaceRoot: '/ws', resolvePending });
    const out = await executeOf(tools, 'resolve')({ reason: 'looks good' });
    expect(out).toBe('applied: a.ts');
    expect(calls).toEqual([
      { sessionKey: 't1', cwd: '/ws', action: 'apply', reason: 'looks good' },
    ]);
  });

  it('reject 以 discard 调用 resolvePending', async () => {
    const calls: unknown[] = [];
    const resolvePending: ResolvePendingFn = (input) => {
      calls.push(input);
      return '';
    };
    const tools = buildResolveToolSet({ threadId: 't2', workspaceRoot: '/ws2', resolvePending });
    const out = await executeOf(tools, 'reject')({ reason: 'not needed' });
    expect(out).toBe('ok: discarded pending preview');
    expect(calls).toEqual([
      { sessionKey: 't2', cwd: '/ws2', action: 'discard', reason: 'not needed' },
    ]);
  });

  it('异常收敛为 error 文本', async () => {
    const resolvePending: ResolvePendingFn = () => {
      throw new Error('boom');
    };
    const tools = buildResolveToolSet({ resolvePending });
    const out = await executeOf(tools, 'resolve')({ reason: 'x' });
    expect(out).toBe('error: boom');
  });

  it('对象结果序列化为 JSON', async () => {
    const resolvePending: ResolvePendingFn = () => ({ ok: true });
    const tools = buildResolveToolSet({ threadId: 't3', resolvePending });
    const out = await executeOf(tools, 'resolve')({ reason: 'x' });
    expect(out).toBe('{"ok":true}');
  });
});
