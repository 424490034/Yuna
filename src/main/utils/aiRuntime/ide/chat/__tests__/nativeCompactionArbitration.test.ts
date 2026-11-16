/**
 * 压缩线路仲裁单测
 *
 * 覆盖：原生成功 / 原生失败回退 / 能力不支持（非回退）与回退事件可观测。
 */
import { arbitrateCompactionLine, buildCompactionFallbackRecord } from '../nativeCompaction/nativeCompactionArbitration';

describe('压缩线路仲裁', () => {
  it('能力支持且原生成功时采用原生线路', () => {
    const decision = arbitrateCompactionLine({
      nativeSupported: true,
      nativeResult: { ok: true },
    });
    expect(decision.line).toBe('native');
    expect(decision.fallback).toBe(false);
    expect(decision.event.line).toBe('native');
  });

  it('能力支持但原生失败时回退本地摘要并产生回退事件', () => {
    const decision = arbitrateCompactionLine({
      nativeSupported: true,
      nativeResult: { ok: false, failure: 'server-error' },
    });
    expect(decision.line).toBe('local-summary');
    expect(decision.fallback).toBe(true);
    expect(decision.reason).toBe('server-error');
    expect(decision.event).toMatchObject({ type: 'compaction-line', fallback: true });
  });

  it('能力不支持时直接本地摘要且不算回退', () => {
    const decision = arbitrateCompactionLine({ nativeSupported: false });
    expect(decision.line).toBe('local-summary');
    expect(decision.fallback).toBe(false);
    expect(decision.reason).toBe('capability-unsupported');
  });

  it('原生未尝试但能力支持时按失败回退（保守）', () => {
    const decision = arbitrateCompactionLine({ nativeSupported: true });
    expect(decision.fallback).toBe(true);
  });
});

describe('压缩回退完整记录', () => {
  /** 主模型身份 */
  const main = { vendorId: 'anthropic', modelId: 'claude-opus-4-6', apiProtocol: 'anthropic-messages' };
  /** 压缩目标身份（专用覆盖生效） */
  const target = {
    modelId: 'claude-haiku-compact',
    apiProtocol: 'anthropic-messages',
    overridden: true,
    modelOverridden: true,
    apiOverridden: false,
  };

  it('实际回退时记录模型、协议、失败证据与处置结论', () => {
    const decision = arbitrateCompactionLine({
      nativeSupported: true,
      nativeResult: { ok: false, failure: 'server-error' },
    });
    const record = buildCompactionFallbackRecord({
      decision,
      main,
      target,
      failure: { kind: 'server-error', status: 503 },
    });
    expect(record).toMatchObject({
      type: 'compaction-fallback',
      line: 'local-summary',
      reason: 'server-error',
      retryable: true,
      disposition: 'local-summary',
      main,
      target,
      failure: { kind: 'server-error', status: 503 },
    });
    expect(typeof record?.at).toBe('number');
  });

  it('原生成功不产生回退记录', () => {
    const decision = arbitrateCompactionLine({ nativeSupported: true, nativeResult: { ok: true } });
    expect(buildCompactionFallbackRecord({ decision, main, target })).toBeNull();
  });

  it('能力不支持属预期路径，不产生回退记录', () => {
    const decision = arbitrateCompactionLine({ nativeSupported: false });
    expect(buildCompactionFallbackRecord({ decision, main, target })).toBeNull();
  });

  it('记录为独立副本，调用方后续修改不污染记录', () => {
    const decision = arbitrateCompactionLine({
      nativeSupported: true,
      nativeResult: { ok: false, failure: 'rate-limited' },
    });
    const record = buildCompactionFallbackRecord({ decision, main, target });
    expect(record?.main).not.toBe(main);
    expect(record?.target).not.toBe(target);
  });
});
