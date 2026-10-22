/**
 * 压缩线路仲裁单测
 *
 * 覆盖：原生成功 / 原生失败回退 / 能力不支持（非回退）与回退事件可观测。
 */
import { arbitrateCompactionLine } from '../nativeCompaction/nativeCompactionArbitration';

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
