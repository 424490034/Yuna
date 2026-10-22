/**
 * 子代理失败终态展示文本单测
 */
import {
  attributeFailure,
  formatFailureAttribution,
  formatSubagentFailureDetail,
} from '../failureAttributionCore';

describe('formatSubagentFailureDetail', () => {
  it('用户中止给出统一文案', () => {
    expect(formatSubagentFailureDetail('aborted by signal', { aborted: true })).toBe('已由用户中断');
  });

  it('空详情使用兜底文案', () => {
    expect(formatSubagentFailureDetail(undefined)).toBe('子代理执行失败（无错误详情）');
    expect(formatSubagentFailureDetail('   ', { fallback: '自定义兜底' })).toBe('自定义兜底');
  });

  it('模型类失败带维度与建议', () => {
    const text = formatSubagentFailureDetail('HTTP 429 rate limit exceeded');
    expect(text).toContain('[模型·');
    expect(text).toContain('建议：');
    expect(text).toContain('限流');
  });

  it('工具类失败带工具维度', () => {
    const text = formatSubagentFailureDetail('command failed: bash');
    expect(text).toContain('[工具·');
  });

  it('环境类失败优先归环境', () => {
    const text = formatSubagentFailureDetail('ENOENT: no such file or directory');
    expect(text).toContain('[环境·');
  });

  it('输出单行且保留原始错误', () => {
    const raw = '请求失败\n第二行细节';
    const text = formatSubagentFailureDetail(raw);
    expect(text).not.toContain('\n');
    expect(text).toContain('请求失败');
    expect(text).toBe(formatFailureAttribution(attributeFailure({ message: raw })));
  });
});
