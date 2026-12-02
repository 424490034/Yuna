/** runtimeFailureCore 单测：errorId 位图、requestId 与 fallback 原因。 */
import {
  buildModelFallbackCause,
  createRuntimeErrorId,
  createRuntimeRequestId,
  deriveModelFallbackTrigger,
} from '../runtimeFailureCore';

describe('runtimeFailureCore', () => {
  it('errorId 按处置标志稳定压位', () => {
    expect(createRuntimeErrorId()).toBe(0);
    expect(createRuntimeErrorId({ usageLimit: true })).toBe(1);
    expect(createRuntimeErrorId({ authError: true })).toBe(2);
    expect(
      createRuntimeErrorId({ usageLimit: true, authError: true, contextOverflow: true }),
    ).toBe(1 + 2 + 16);
  });

  it('requestId 单调且带线程与批次', () => {
    const first = createRuntimeRequestId('thread-a');
    const second = createRuntimeRequestId('thread-b', 7);
    expect(first).not.toBe(second);
    expect(first.startsWith('req_thread-a_')).toBe(true);
    expect(second.includes('_7_')).toBe(true);
  });

  it('凭据缺失优先判定 missing-credential', () => {
    expect(deriveModelFallbackTrigger({ missingCredential: true })).toBe(
      'missing-credential',
    );
    expect(deriveModelFallbackTrigger({ flags: { authError: true } })).toBe(
      'missing-credential',
    );
  });

  it('用量预检先于 agent-loop', () => {
    expect(
      deriveModelFallbackTrigger({ usagePreflight: true, agentLoop: true }),
    ).toBe('usage-preflight');
    expect(deriveModelFallbackTrigger({ flags: { usageLimit: true } })).toBe(
      'usage-preflight',
    );
  });

  it('agent 循环停轮与请求失败区分', () => {
    expect(deriveModelFallbackTrigger({ agentLoop: true })).toBe('agent-loop');
    expect(deriveModelFallbackTrigger({})).toBe('request-error');
  });

  it('fallback 字段空原因时省略 reason', () => {
    expect(buildModelFallbackCause({ from: 'm1', trigger: 'request-error' })).toEqual({
      from: 'm1',
      trigger: 'request-error',
    });
    expect(
      buildModelFallbackCause({ from: 'm1', trigger: 'agent-loop', reason: ' 超步数 ' }),
    ).toEqual({ from: 'm1', trigger: 'agent-loop', reason: '超步数' });
  });
});
