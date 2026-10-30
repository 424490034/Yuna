// info AgentManager app 信封单测：app 域 + 智能体身份透传与白名单归一化
import { buildAppFeatureEnvelope, createAppEnvelopeShell } from '../utils/appFeatureEnvelope';

// info 平台壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info 构造记录调用的假壳
function createBaseShell(): { shell: YunaShell; invoke: jest.Mock } {
  const invoke = jest.fn(async () => ({ ok: true }));
  return { shell: { invoke } as unknown as YunaShell, invoke };
}

describe('app 特性信封', () => {
  it('无智能体身份时只输出 featureType app', () => {
    expect(buildAppFeatureEnvelope()).toEqual({ featureType: 'app' });
    expect(buildAppFeatureEnvelope({ agentId: '   ' })).toEqual({ featureType: 'app' });
  });

  it('携带 agentId/agentType 时输出白名单上下文', () => {
    expect(
      buildAppFeatureEnvelope({ agentId: 'custom:reviewer', agentType: 'claudeCode' }),
    ).toEqual({
      featureType: 'app',
      featureContext: { agentId: 'custom:reviewer', agentType: 'claudeCode' },
    });
  });

  it('去除空白并按上限丢弃超长身份（不截断避免指向错误）', () => {
    expect(buildAppFeatureEnvelope({ agentId: '  custom:a  ' })).toEqual({
      featureType: 'app',
      featureContext: { agentId: 'custom:a' },
    });
    expect(buildAppFeatureEnvelope({ agentId: 'a'.repeat(501) })).toEqual({
      featureType: 'app',
    });
    expect(
      buildAppFeatureEnvelope({ agentId: 'custom:a', agentType: 'b'.repeat(101) }),
    ).toEqual({
      featureType: 'app',
      featureContext: { agentId: 'custom:a' },
    });
  });

  it.each(['chat:send', 'queue:enqueue', 'chat:editResend'])(
    '%s 注入 app 域与智能体身份并覆盖调用方残留上下文',
    async (channel) => {
      const { shell, invoke } = createBaseShell();
      const decorated = createAppEnvelopeShell(shell, () => ({
        agentId: 'builtin:search',
        agentType: 'claudeCode',
      }));

      await decorated.invoke(channel, {
        threadId: 't1',
        text: 'hello',
        featureType: 'terminal',
        featureContext: { mode: 'claude' },
      });

      expect(invoke).toHaveBeenLastCalledWith(channel, {
        threadId: 't1',
        text: 'hello',
        featureType: 'app',
        featureContext: { agentId: 'builtin:search', agentType: 'claudeCode' },
      });
    },
  );

  it('无智能体身份时清除调用方残留上下文', async () => {
    const { shell, invoke } = createBaseShell();
    const decorated = createAppEnvelopeShell(shell, () => ({}));

    await decorated.invoke('chat:send', {
      threadId: 't1',
      text: 'hello',
      featureContext: { mode: 'claude' },
    });

    expect(invoke).toHaveBeenLastCalledWith('chat:send', {
      threadId: 't1',
      text: 'hello',
      featureType: 'app',
    });
  });

  it('非信封通道与位置参数原样透传', async () => {
    const { shell, invoke } = createBaseShell();
    const decorated = createAppEnvelopeShell(shell, () => ({ agentId: 'custom:a' }));

    await decorated.invoke('chat:abort', 't1');
    await decorated.invoke('chat:steer', { threadId: 't1', text: '继续' });

    expect(invoke).toHaveBeenNthCalledWith(1, 'chat:abort', 't1');
    expect(invoke).toHaveBeenNthCalledWith(2, 'chat:steer', {
      threadId: 't1',
      text: '继续',
    });
  });
});
