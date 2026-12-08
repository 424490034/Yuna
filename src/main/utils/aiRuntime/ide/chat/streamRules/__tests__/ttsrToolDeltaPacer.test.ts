// info ttsrToolDeltaPacer 单测：首增量直投、换行+间隔合并、滞留文本与 final 冲刷
import { TtsrToolDeltaPacer, TTSR_TOOL_CHECK_INTERVAL_MS } from '../ttsrToolDeltaPacer';

describe('TtsrToolDeltaPacer', () => {
  it('首个增量立即返回，即使无换行', () => {
    const pacer = new TtsrToolDeltaPacer();
    expect(pacer.pace('t1', 'abc', 1_000)).toBe('abc');
  });

  it('后续无换行增量被跳过并累积', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'line1', 1_000);
    expect(pacer.pace('t1', 'x', 1_500)).toBeUndefined();
  });

  it('有换行但间隔不足时仍跳过', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'line1', 1_000);
    expect(pacer.pace('t1', 'line2\n', 1_100)).toBeUndefined();
  });

  it('换行且间隔达标时返回累积文本（含被跳过部分）', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'line1', 1_000);
    pacer.pace('t1', 'skip', 1_200);
    const out = pacer.pace('t1', 'line2\n', 1_000 + TTSR_TOOL_CHECK_INTERVAL_MS);
    expect(out).toBe('skipline2\n');
  });

  it('JSON 转义换行也视为完成一行', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'a', 1_000);
    const out = pacer.pace('t1', 'b\\n', 1_000 + TTSR_TOOL_CHECK_INTERVAL_MS);
    expect(out).toBe('b\\n');
  });

  it('drain 取出并清除未校验滞留文本', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'head', 1_000);
    pacer.pace('t1', 'tail', 1_100);
    expect(pacer.drain('t1')).toBe('tail');
    // 已清除：再次 drain 无滞留
    expect(pacer.drain('t1')).toBeUndefined();
  });

  it('无滞留时 drain 返回 undefined', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'only', 1_000);
    expect(pacer.drain('t1')).toBeUndefined();
  });

  it('不同工具调用 id 状态互相隔离', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'a', 1_000);
    expect(pacer.pace('t2', 'b', 1_200)).toBe('b');
  });

  it('clear 清空全部状态', () => {
    const pacer = new TtsrToolDeltaPacer();
    pacer.pace('t1', 'a', 1_000);
    pacer.pace('t1', 'b', 1_100);
    pacer.clear();
    expect(pacer.drain('t1')).toBeUndefined();
  });
});
