/**
 * 租用运行时绑定测试：vast/ 模型经 runModeChat 走隧道适配。
 * @jest-environment node
 */
import { bindRemoteRuntime, getRemoteRuntime, remoteModelIds } from '../remoteRuntime';
import { runModeChat } from '../codingChat';

describe('remoteRuntime', () => {
  afterEach(() => {
    bindRemoteRuntime(null);
  });

  it('未绑定时对假服务返回 null', () => {
    expect(getRemoteRuntime({} as never)).toBeNull();
  });

  it('绑定后 vast/ 模型经运行时对话', async () => {
    const chat = jest.fn(async (_name: string, _body: Record<string, unknown>) => ({
      ok: true as const,
      value: { choices: [{ message: { role: 'assistant', content: '来自租用实例' } }] },
    }));
    bindRemoteRuntime(() => ({
      vast: {} as never,
      ssh: {} as never,
      tunnels: { list: () => [{ key: 'k', instanceId: 1, name: 'inst1', localPort: 1, remotePort: 8080, status: 'ready' as const, createdAt: 0 }] } as never,
      chat,
      chatStream: async () => ({ ok: true }),
    }));
    const result = await runModeChat(
      {} as never,
      () => undefined,
      {
        mode: 'writing',
        systemPrompt: 'sys',
        modelId: 'vast/inst1',
        messages: [{ role: 'user', content: 'hi' }],
      },
    );
    expect(result.text).toBe('来自租用实例');
    expect(chat.mock.calls[0][0]).toBe('inst1');
    expect(remoteModelIds(getRemoteRuntime({} as never))).toHaveLength(1);
  });
});
