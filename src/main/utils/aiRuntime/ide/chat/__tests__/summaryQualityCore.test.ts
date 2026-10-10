/**
 * summaryQualityCore 测试 — 度量口径与评审门禁阈值语义
 */
import {
  computeSummaryQualityMetrics,
  countWords,
  reviewSummaryDraft,
  SUMMARY_MIN_COMPRESSION_RATIO,
} from '../summaryQualityCore';

describe('countWords', () => {
  it('空串与纯空白返回 0（防 split 陷阱）', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   \n\t ')).toBe(0);
  });

  it('常规分词统计', () => {
    expect(countWords('hello world foo')).toBe(3);
  });
});

describe('computeSummaryQualityMetrics', () => {
  it('草稿短于源 → 正压缩比且 token 两侧同口径', () => {
    // info 源混入空格分隔的英文词：CJK 无空白词，纯中文 word 统计无区分度
    const source = `${'hello world '.repeat(40)}中文技术细节与上下文。`.repeat(5);
    const draft = '短摘要';
    const metrics = computeSummaryQualityMetrics(source, draft);
    expect(metrics.sourceTokens).toBeGreaterThan(metrics.draftTokens);
    expect(metrics.ratio).toBeGreaterThan(0);
    expect(metrics.ratio).toBeLessThan(1);
    expect(metrics.sourceWords).toBeGreaterThan(metrics.draftWords);
  });

  it('草稿比源长 → 负压缩比（反向膨胀）', () => {
    const metrics = computeSummaryQualityMetrics('短源', '膨胀草稿'.repeat(50));
    expect(metrics.ratio).toBeLessThan(0);
  });
});

describe('reviewSummaryDraft', () => {
  it('空草稿 → 拒绝并给出原因', () => {
    const review = reviewSummaryDraft('源内容'.repeat(100), '   ');
    expect(review.verdict).toBe('rejected');
    expect(review.reasons).toContain('摘要草稿为空');
  });

  it('未有效压缩（草稿接近源长度）→ 拒绝', () => {
    const source = '需要被压缩的历史内容。'.repeat(30);
    const review = reviewSummaryDraft(source, `${source}轻微改写`);
    expect(review.verdict).toBe('rejected');
    expect(review.reasons[0]).toContain('压缩比不足');
  });

  it('有效压缩草稿 → 通过且无原因', () => {
    const source = '完整对话历史，包含用户请求、工具调用与产出结果。'.repeat(30);
    const review = reviewSummaryDraft(source, '用户要求实现功能 A，已完成并验证。');
    expect(review.verdict).toBe('approved');
    expect(review.reasons).toHaveLength(0);
  });

  it('delta 合并场景：minRatio 传 0 时仅拒绝膨胀', () => {
    const oldSummary = '旧摘要内容。'.repeat(10);
    // info 轻度增量：合并结果略短于「旧摘要+增量」源 → 0 阈值放行（0.1 阈值会误杀）
    const increment = '又谈了两句。';
    const merged = `${oldSummary}已记。`;
    const source = `${oldSummary}${increment}`;
    const loose = reviewSummaryDraft(source, merged, 0);
    const strict = reviewSummaryDraft(source, merged);
    expect(loose.verdict).toBe('approved');
    expect(strict.verdict).toBe('rejected');
  });

  it('delta 合并场景：越合越长（膨胀）→ 0 阈值也拒绝', () => {
    const source = '旧摘要加少量增量。';
    const merged = '膨胀后的超长合并摘要。'.repeat(30);
    const review = reviewSummaryDraft(source, merged, 0);
    expect(review.verdict).toBe('rejected');
  });

  it('压缩比下限常量语义（10%）', () => {
    expect(SUMMARY_MIN_COMPRESSION_RATIO).toBe(0.1);
  });
});
