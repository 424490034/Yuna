/**
 * advisorDeltaSplitCore 测试：首次全量、追加走增量（边界正确）、
 * 重复送审跳过、重写/缩短回退全量、reset 复位。
 */
import { ADVISOR_DELTA_ANCHOR_BYTES, resetAdvisorDelta, splitAdvisorDelta } from '../advisorDeltaSplitCore';

describe('splitAdvisorDelta', () => {
  beforeEach(() => {
    resetAdvisorDelta('t-delta');
  });

  it('首次送审走全量并建立状态', () => {
    const result = splitAdvisorDelta('t-delta', 'user: 第一段');
    expect(result.mode).toBe('full');
    expect(result.segment).toBe('user: 第一段');
  });

  it('严格追加走增量且边界正确（只送新增段）', () => {
    const first = 'user: 第一段\n\nassistant: 回答';
    splitAdvisorDelta('t-delta', first);
    const appended = `${first}\n\nassistant: 新增动作`;
    const result = splitAdvisorDelta('t-delta', appended);
    expect(result.mode).toBe('delta');
    expect(result.segment).toBe('\n\nassistant: 新增动作');
  });

  it('同 transcript 重复送审走 skip', () => {
    splitAdvisorDelta('t-delta', 'user: 同一段');
    const result = splitAdvisorDelta('t-delta', 'user: 同一段');
    expect(result.mode).toBe('skip');
    expect(result.segment).toBe('');
  });

  it('重写（长度更长但锚点对不上）回退全量', () => {
    splitAdvisorDelta('t-delta', 'user: 原始内容');
    const rewritten = 'user: 重写后的完全不同内容，且长度更长一些';
    const result = splitAdvisorDelta('t-delta', rewritten);
    expect(result.mode).toBe('full');
    expect(result.segment).toBe(rewritten);
  });

  it('长度缩短回退全量', () => {
    splitAdvisorDelta('t-delta', 'user: 较长的原始内容片段');
    const result = splitAdvisorDelta('t-delta', 'user: 短');
    expect(result.mode).toBe('full');
    expect(result.segment).toBe('user: 短');
  });

  it('同长度但内容不同回退全量', () => {
    splitAdvisorDelta('t-delta', 'user: aaa');
    const result = splitAdvisorDelta('t-delta', 'user: bbb');
    expect(result.mode).toBe('full');
  });

  it('重写回退全量后可恢复增量', () => {
    splitAdvisorDelta('t-delta', 'user: 原始');
    splitAdvisorDelta('t-delta', 'user: 重写内容更长');
    const appended = 'user: 重写内容更长\n\nassistant: 追加';
    const result = splitAdvisorDelta('t-delta', appended);
    expect(result.mode).toBe('delta');
    expect(result.segment).toBe('\n\nassistant: 追加');
  });

  it('超锚点长度的接缝仍可校验（锚点只存末尾采样）', () => {
    // 首轮长度远超锚点长度，锚点只保留末尾 ADVISOR_DELTA_ANCHOR_BYTES 字节
    const first = `user: ${'a'.repeat(ADVISOR_DELTA_ANCHOR_BYTES * 4)}`;
    splitAdvisorDelta('t-delta', first);
    const result = splitAdvisorDelta('t-delta', `${first}\n\nassistant: 新增`);
    expect(result.mode).toBe('delta');
    expect(result.segment).toBe('\n\nassistant: 新增');
  });

  it('reset 后重新走全量', () => {
    splitAdvisorDelta('t-delta', 'user: 已有状态');
    resetAdvisorDelta('t-delta');
    const result = splitAdvisorDelta('t-delta', 'user: 已有状态');
    expect(result.mode).toBe('full');
  });

  it('线程间状态隔离', () => {
    splitAdvisorDelta('t-delta-a', 'user: a 线程');
    const result = splitAdvisorDelta('t-delta-b', 'user: b 线程');
    expect(result.mode).toBe('full');
  });
});
