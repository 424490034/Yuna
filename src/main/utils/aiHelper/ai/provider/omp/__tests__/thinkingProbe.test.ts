/**
 * 思考能力探测单测：命中方言记录 observed / 全部拒绝 rejected / 不确定 skipped
 */
import {
  classifyOmpThinkingProbeOutcome,
  resolveOmpThinkingProbeFormats,
  runOmpThinkingProbe,
  type OmpThinkingAttemptRunner,
} from '../thinkingProbe';

describe('resolveOmpThinkingProbeFormats', () => {
  it('按协议返回方言批次，未知协议返回空', () => {
    expect(resolveOmpThinkingProbeFormats('openai-completions')).toEqual([
      ['openai'],
      ['openrouter', 'zai', 'qwen'],
    ]);
    expect(resolveOmpThinkingProbeFormats('anthropic-messages')).toEqual([
      ['anthropic-adaptive'],
      ['anthropic-budget'],
    ]);
    expect(resolveOmpThinkingProbeFormats('kiro-api')).toEqual([]);
  });
});

describe('classifyOmpThinkingProbeOutcome', () => {
  it('400/422 视为拒绝，5xx/401 视为不确定，2xx 视为接受', () => {
    expect(classifyOmpThinkingProbeOutcome({ statusCode: 400 })).toBe('rejected');
    expect(classifyOmpThinkingProbeOutcome({ statusCode: 422 })).toBe('rejected');
    expect(classifyOmpThinkingProbeOutcome({ statusCode: 500 })).toBe('inconclusive');
    expect(classifyOmpThinkingProbeOutcome({ statusCode: 401 })).toBe('inconclusive');
    expect(classifyOmpThinkingProbeOutcome({ statusCode: 200 })).toBe('accepted');
  });
});

describe('runOmpThinkingProbe', () => {
  it('首个被接受的方言返回 ok 并记录 observed', async () => {
    const runner: OmpThinkingAttemptRunner = async ({ format }) =>
      format === 'openai'
        ? { statusCode: 200, reasoningTokens: 5 }
        : { statusCode: 400 };
    const result = await runOmpThinkingProbe({
      api: 'openai-completions',
      effort: 'medium',
      credentialStatus: 'ready',
      runAttempt: runner,
    });
    expect(result.status).toBe('ok');
    expect(result.format).toBe('openai');
    expect(result.observed).toBe(true);
    expect(result.efforts).toEqual(['medium']);
  });

  it('全部方言拒绝时返回 rejected', async () => {
    const runner: OmpThinkingAttemptRunner = async () => ({ statusCode: 400 });
    const result = await runOmpThinkingProbe({
      api: 'openai-completions',
      runAttempt: runner,
    });
    expect(result.status).toBe('rejected');
    expect(result.attempts).toHaveLength(4);
    expect(result.attempts.every((attempt) => !attempt.observed)).toBe(true);
  });

  it('传输不确定时返回 skipped/probe_inconclusive', async () => {
    const runner: OmpThinkingAttemptRunner = async () => {
      throw new Error('network down');
    };
    const result = await runOmpThinkingProbe({
      api: 'openai-responses',
      runAttempt: runner,
    });
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('probe_inconclusive');
  });

  it('无凭据或未知协议不发起探测', async () => {
    let calls = 0;
    const runner: OmpThinkingAttemptRunner = async () => {
      calls += 1;
      return { statusCode: 200 };
    };
    const skippedByCredential = await runOmpThinkingProbe({
      api: 'openai-completions',
      credentialStatus: 'skipped',
      runAttempt: runner,
    });
    expect(skippedByCredential.reason).toBe('missing_credentials');

    const skippedByApi = await runOmpThinkingProbe({
      api: 'kiro-api',
      credentialStatus: 'ready',
      runAttempt: runner,
    });
    expect(skippedByApi.reason).toBe('unsupported_api');
    expect(calls).toBe(0);
  });
});
