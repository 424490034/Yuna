import {
  buildCompactionDisplaySummary,
  COMPACTION_DISPLAY_SUMMARY_MAX_CHARS,
} from '../compactionDisplaySummaryCore';

describe('compactionDisplaySummaryCore：显示用短摘要派生', () => {
  it('取首个有内容行并去掉 markdown 前缀', () => {
    const summary = '## 本次压缩摘要\n\n- 完成插件升级\n- 补验证';
    expect(buildCompactionDisplaySummary(summary)).toBe('本次压缩摘要');
  });

  it('跳过空行与纯列表/引用符号行，折叠行内空白', () => {
    const summary = '\n\n> \n>   修复   标题漂移\n后续细节';
    expect(buildCompactionDisplaySummary(summary)).toBe('修复 标题漂移');
  });

  it('超长按默认上限截断并加省略号', () => {
    const longLine = '甲'.repeat(COMPACTION_DISPLAY_SUMMARY_MAX_CHARS + 10);
    const result = buildCompactionDisplaySummary(longLine);
    expect(result).toBe(`${'甲'.repeat(COMPACTION_DISPLAY_SUMMARY_MAX_CHARS)}…`);
  });

  it('支持自定义上限；非法上限回落默认值', () => {
    expect(buildCompactionDisplaySummary('一二三四五六', { maxChars: 4 })).toBe('一二三四…');
    const fallback = buildCompactionDisplaySummary('甲'.repeat(COMPACTION_DISPLAY_SUMMARY_MAX_CHARS + 1), {
      maxChars: 0,
    });
    expect(fallback).toBe(`${'甲'.repeat(COMPACTION_DISPLAY_SUMMARY_MAX_CHARS)}…`);
  });

  it('空正文返回 undefined', () => {
    expect(buildCompactionDisplaySummary('')).toBeUndefined();
    expect(buildCompactionDisplaySummary('   \n\t\n')).toBeUndefined();
  });
});
