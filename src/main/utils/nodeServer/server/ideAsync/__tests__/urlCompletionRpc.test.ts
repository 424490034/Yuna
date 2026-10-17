// info 隔离 chatRpc 大依赖链（本 RPC 仅消费会话快照的 workspaceRoot）
jest.mock('../chatRpc', () => ({
  readChatSnapshotReadonly: () => ({ threads: [{ id: 't1', workspaceRoot: '/w' }] }),
}));

import urlCompletionRpc from '../urlCompletionRpc';
import { IdeUrlRouter } from '../../../../aiRuntime/ide/chat/ideUrlRouterCore';
import type { ProtocolHandler } from '../../../../aiRuntime/ide/chat/ideUrlRouterTypes';

type Props = Parameters<typeof urlCompletionRpc>[0];

/** 构造 RPC 入参 */
function makeProps(body: Record<string, unknown>): Props {
  return { requestBody: { body } } as unknown as Props;
}

/** 可补全 scheme 桩 handler */
const skillHandler: ProtocolHandler = {
  scheme: 'skill',
  spec: { backing: 'virtual', selectors: 'lines', immutable: true },
  resolve: async (url) => ({ url: url.href, content: '', contentType: 'text/plain' }),
  complete: async (query) => [{ value: `skill://${query ?? ''}`, description: '技能' }],
};

describe('urlCompletionRpc', () => {
  beforeEach(() => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(skillHandler);
  });

  it('op=schemes 返回实现 complete 的 scheme', async () => {
    const resp = await urlCompletionRpc(makeProps({ op: 'schemes' }));
    expect(resp.ok).toBe(true);
    expect(resp.schemes).toContain('skill');
  });

  it('op=complete 按 scheme/query 返回候选', async () => {
    const resp = await urlCompletionRpc(makeProps({ op: 'complete', scheme: 'skill', query: 'alp', threadId: 't1' }));
    expect(resp.ok).toBe(true);
    expect(resp.items).toEqual([{ value: 'skill://alp', description: '技能' }]);
  });

  it('非法 op / 缺 scheme 返回错误', async () => {
    expect((await urlCompletionRpc(makeProps({ op: 'nope' }))).ok).toBe(false);
    expect((await urlCompletionRpc(makeProps({ op: 'complete' }))).ok).toBe(false);
  });
});
