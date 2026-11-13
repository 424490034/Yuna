// info 终端 feature 信封测试：三模式注入、可选字段省略、通道隔离
import {
  buildTerminalFeatureEnvelope,
  createTerminalEnvelopeShell,
} from '../terminalFeatureEnvelope';
import type { YunaShellApi } from '../terminalFeatureEnvelope';

// info 记录 invoke 调用的平台壳桩
function createShell(): { shell: YunaShellApi; invoke: jest.Mock } {
  const invoke = jest.fn(async () => ({ ok: true }));
  const shell = { invoke } as unknown as YunaShellApi;
  return { shell, invoke };
}

describe('terminalFeatureEnvelope', () => {
  it.each(['resident', 'claude', 'opencode'] as const)(
    '%s 模式携带 featureType/featureContext',
    (mode) => {
      const envelope = buildTerminalFeatureEnvelope({
        mode,
        cwd: 'D:/work/demo',
        sessionKey: 'terminal-1',
        terminalTitle: '项目终端',
        terminalSnapshot: 'snapshot',
      });
      expect(envelope).toEqual({
        featureType: 'terminal',
        featureContext: {
          mode,
          terminalSnapshot: 'snapshot',
          cwd: 'D:/work/demo',
          sessionKey: 'terminal-1',
          terminalTitle: '项目终端',
        },
      });
    },
  );

  it('空值省略终端快照/cwd/sessionKey，不伪造字段', () => {
    const envelope = buildTerminalFeatureEnvelope({ mode: 'resident' });
    expect(envelope.featureContext).toEqual({ mode: 'resident' });
  });

  it('超长快照按白名单上限保留尾部，超长 cwd/sessionKey 省略', () => {
    const snapshot = 'x'.repeat(200_005);
    const envelope = buildTerminalFeatureEnvelope({
      mode: 'claude',
      terminalSnapshot: snapshot,
      cwd: `D:/${'a'.repeat(2_000)}`,
      sessionKey: 's'.repeat(501),
    });
    expect(envelope.featureContext.terminalSnapshot).toBe(snapshot.slice(-200_000));
    expect(envelope.featureContext.cwd).toBeUndefined();
    expect(envelope.featureContext.sessionKey).toBeUndefined();
  });

  it('chat:send / queue:enqueue / editResend / continue 注入信封并保留原载荷', async () => {
    const { shell, invoke } = createShell();
    const wrapped = createTerminalEnvelopeShell(shell, () => ({
      mode: 'opencode',
      cwd: 'D:/work/demo',
      sessionKey: 'term-2',
    }));

    await wrapped.invoke('chat:send', { threadId: 't1', text: 'hello' });
    await wrapped.invoke('queue:enqueue', { threadId: 't1', text: 'queued' });
    await wrapped.invoke('chat:editResend', { threadId: 't1', visibleIndex: 1, text: 'edit' });
    await wrapped.invoke('chat:continue', { threadId: 't1', streamNonce: 3 });

    // info 原字段保留，信封字段追加
    expect(invoke.mock.calls[0]?.[1]).toMatchObject({
      threadId: 't1',
      text: 'hello',
      featureType: 'terminal',
      featureContext: { mode: 'opencode', cwd: 'D:/work/demo', sessionKey: 'term-2' },
    });
    expect(invoke.mock.calls[1]?.[1]).toMatchObject({ featureType: 'terminal', text: 'queued' });
    expect(invoke.mock.calls[2]?.[1]).toMatchObject({ featureType: 'terminal', visibleIndex: 1 });
    expect(invoke.mock.calls[3]?.[1]).toMatchObject({
      threadId: 't1',
      streamNonce: 3,
      featureType: 'terminal',
      featureContext: { mode: 'opencode', cwd: 'D:/work/demo', sessionKey: 'term-2' },
    });
  });

  it('chat:steer 与其它通道保持位置参数透传，不注入信封', async () => {
    const { shell, invoke } = createShell();
    const wrapped = createTerminalEnvelopeShell(shell, () => ({ mode: 'resident' }));

    await wrapped.invoke('chat:steer', 't1', 'text');
    await wrapped.invoke('threads:select', 't1');

    expect(invoke).toHaveBeenNthCalledWith(1, 'chat:steer', 't1', 'text');
    expect(invoke).toHaveBeenNthCalledWith(2, 'threads:select', 't1');
  });
});
