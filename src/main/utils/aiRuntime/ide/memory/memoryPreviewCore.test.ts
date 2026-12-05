/**
 * memoryPreviewCore 测试 — 召回预览按查询居中、两端省略、CJK 无空格命中、
 * 码点安全头部截断与巩固原文保全分类
 */
import {
  classifyMemoryEvidenceEncoding,
  clipRecallContentAroundQuery,
  clipTextHeadSafely,
} from './memoryPreviewCore';

describe('clipRecallContentAroundQuery', () => {
  it('内容未超限时原样返回', () => {
    const result = clipRecallContentAroundQuery({ content: 'short', query: 'sh', limitChars: 40 });
    expect(result.text).toBe('short');
    expect(result.clippedHead).toBe(false);
    expect(result.clippedTail).toBe(false);
  });

  it('中段命中时显示命中窗口并两端省略', () => {
    const content = `${'H'.repeat(80)} TARGET ${'T'.repeat(80)}`;
    const result = clipRecallContentAroundQuery({ content, query: 'TARGET', limitChars: 40 });
    expect(result.text).toContain('TARGET');
    expect(result.text.startsWith('…')).toBe(true);
    expect(result.text.endsWith('…')).toBe(true);
    expect(result.clippedHead).toBe(true);
    expect(result.clippedTail).toBe(true);
    expect(result.matched).toBe(true);
  });

  it('命中在头部时不裁剪头部', () => {
    const content = `TARGET ${'x'.repeat(200)}`;
    const result = clipRecallContentAroundQuery({ content, query: 'TARGET', limitChars: 40 });
    expect(result.text.startsWith('…')).toBe(false);
    expect(result.text).toContain('TARGET');
    expect(result.clippedHead).toBe(false);
    expect(result.clippedTail).toBe(true);
  });

  it('无命中时回退头部并标记尾部裁剪', () => {
    const result = clipRecallContentAroundQuery({
      content: 'abcdefghij',
      query: 'zzz',
      limitChars: 4,
    });
    expect(result.text.startsWith('abcd')).toBe(true);
    expect(result.text.endsWith('…')).toBe(true);
    expect(result.clippedHead).toBe(false);
    expect(result.matched).toBe(false);
  });

  it('CJK 无空格查询也能选中命中窗口', () => {
    const content = `${'前'.repeat(50)}关键词${'后'.repeat(50)}`;
    const result = clipRecallContentAroundQuery({ content, query: '关键词', limitChars: 20 });
    expect(result.text).toContain('关键词');
    expect(result.matched).toBe(true);
    expect(result.clippedHead).toBe(true);
    expect(result.clippedTail).toBe(true);
  });

  it('非正数上限返回空文本并标记裁剪', () => {
    const result = clipRecallContentAroundQuery({ content: 'abc', query: '', limitChars: 0 });
    expect(result.text).toBe('');
    expect(result.clippedHead).toBe(true);
    expect(result.clippedTail).toBe(true);
  });
});

describe('clipTextHeadSafely', () => {
  it('不超过上限时原样返回', () => {
    expect(clipTextHeadSafely('abc', 10)).toBe('abc');
  });

  it('截断不切断 UTF-16 代理对', () => {
    const clipped = clipTextHeadSafely('😀😀', 3);
    expect(clipped).toBe('😀');
    expect(Array.from(clipped).length).toBe(1);
  });
});

describe('classifyMemoryEvidenceEncoding', () => {
  it('无候选时按原文保全', () => {
    expect(classifyMemoryEvidenceEncoding([])).toBe('verbatim');
  });

  it('仅无换行的 fact 可编码', () => {
    expect(classifyMemoryEvidenceEncoding([{ memoryType: 'fact', content: 'a=b' }])).toBe('encoded');
    expect(classifyMemoryEvidenceEncoding([{ memoryType: 'fact', content: 'a\nb' }])).toBe('verbatim');
    expect(classifyMemoryEvidenceEncoding([{ memoryType: 'fact', content: '   ' }])).toBe('verbatim');
  });

  it('非 fact 一律保留原文', () => {
    expect(classifyMemoryEvidenceEncoding([{ memoryType: 'transcript', content: 'x' }])).toBe(
      'verbatim',
    );
  });

  it('混合候选返回 mixed', () => {
    expect(
      classifyMemoryEvidenceEncoding([
        { memoryType: 'fact', content: 'a=b' },
        { memoryType: 'transcript', content: 'raw' },
      ]),
    ).toBe('mixed');
  });
});
