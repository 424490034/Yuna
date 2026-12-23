// feature 信封壳测试：会话域注入、透传与残留字段清理
import {
  createAgentChatEnvelopeShell,
  type AgentChatShell,
} from '../runtime/envelopeShell';
import type { AgentChatThreadScope } from '../types/surface';

// 构造最小平台壳与调用记录
function createBaseShell(): {
  shell: AgentChatShell;
  invoke: jest.Mock;
  subscribeChat: jest.Mock;
} {
  const invoke = jest.fn(async () => ({ ok: true }));
  const subscribeChat = jest.fn(() => () => undefined);
  const shell = {
    invoke,
    subscribeChat,
  } as unknown as AgentChatShell;
  return { shell, invoke, subscribeChat };
}

describe('createAgentChatEnvelopeShell', () => {
  it('chat:send 注入 featureType 与 featureContext，并保留原载荷字段', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, {
      getScope: () => ({ featureType: 'terminal', featureContext: { cwd: '/repo' } }),
    });

    await wrapped.invoke('chat:send', { threadId: 't1', text: 'hi' });

    expect(invoke).toHaveBeenCalledWith('chat:send', {
      threadId: 't1',
      text: 'hi',
      featureType: 'terminal',
      featureContext: { cwd: '/repo' },
    });
  });

  it('queue:enqueue / chat:editResend / chat:continue 同样注入信封', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, {
      getScope: () => ({ featureType: 'browser', featureContext: { url: 'https://example.com' } }),
    });

    await wrapped.invoke('queue:enqueue', { threadId: 't1', text: 'a' });
    await wrapped.invoke('chat:editResend', { threadId: 't1', visibleIndex: 1, text: 'b' });
    await wrapped.invoke('chat:continue', { threadId: 't1' });

    expect(invoke).toHaveBeenCalledTimes(3);
    for (const call of invoke.mock.calls) {
      expect(call[1]).toMatchObject({
        featureType: 'browser',
        featureContext: { url: 'https://example.com' },
      });
    }
  });

  it('非信封通道与位置参数通道原样透传', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, {
      getScope: () => ({ featureType: 'terminal' }),
    });

    await wrapped.invoke('threads:listLightScoped', '/repo');
    await wrapped.invoke('chat:steer', 't1', '继续');

    expect(invoke).toHaveBeenNthCalledWith(1, 'threads:listLightScoped', '/repo');
    expect(invoke).toHaveBeenNthCalledWith(2, 'chat:steer', 't1', '继续');
  });

  it('无 featureContext 时删除调用方残留字段', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, {
      getScope: () => ({ featureType: 'app' }),
    });

    await wrapped.invoke('chat:send', {
      threadId: 't1',
      text: 'hi',
      featureType: 'terminal',
      featureContext: { cwd: '/old' },
    });

    expect(invoke).toHaveBeenCalledWith('chat:send', { threadId: 't1', text: 'hi', featureType: 'app' });
  });

  it('仅 featureContext 时只注入上下文，不覆盖调用方 featureType', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, {
      getScope: () => ({ featureContext: { cwd: '/only-context' } }),
    });

    await wrapped.invoke('chat:send', { threadId: 't1', text: 'hi', featureType: 'terminal' });

    expect(invoke).toHaveBeenCalledWith('chat:send', {
      threadId: 't1',
      text: 'hi',
      featureType: 'terminal',
      featureContext: { cwd: '/only-context' },
    });
  });

  it('作用域为空对象时原样透传', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, { getScope: () => ({}) });

    await wrapped.invoke('chat:send', { threadId: 't1', text: 'hi', featureType: 'terminal' });

    expect(invoke).toHaveBeenCalledWith('chat:send', {
      threadId: 't1',
      text: 'hi',
      featureType: 'terminal',
    });
  });

  it('getScope 返回 undefined 时原样透传', async () => {
    const { shell, invoke } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, { getScope: () => undefined });

    await wrapped.invoke('chat:send', { threadId: 't1', text: 'hi' });

    expect(invoke).toHaveBeenCalledWith('chat:send', { threadId: 't1', text: 'hi' });
  });

  it('getScope 每次调用实时读取（逐轮上下文变化即时生效）', async () => {
    const { shell, invoke } = createBaseShell();
    let scope: AgentChatThreadScope | undefined = { featureType: 'terminal', featureContext: { cwd: '/a' } };
    const wrapped = createAgentChatEnvelopeShell(shell, { getScope: () => scope });

    await wrapped.invoke('chat:send', { threadId: 't1', text: '1' });
    scope = { featureType: 'terminal', featureContext: { cwd: '/b' } };
    await wrapped.invoke('chat:send', { threadId: 't1', text: '2' });

    expect(invoke.mock.calls[0][1]).toMatchObject({ featureContext: { cwd: '/a' } });
    expect(invoke.mock.calls[1][1]).toMatchObject({ featureContext: { cwd: '/b' } });
  });

  it('保留原壳其它方法与订阅能力', async () => {
    const { shell, subscribeChat } = createBaseShell();
    const wrapped = createAgentChatEnvelopeShell(shell, { getScope: () => undefined });

    const unsubscribe = wrapped.subscribeChat(() => undefined);

    expect(unsubscribe).toBeInstanceOf(Function);
    expect(subscribeChat).toHaveBeenCalledTimes(1);
  });
});
