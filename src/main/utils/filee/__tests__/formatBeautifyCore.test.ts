/**
 * formatBeautifyCore 单测 — 适用性判定、提示词、分块、结构守卫与大纲转页
 */

import {
  BEAUTIFY_CHUNK_MAX_CHARS,
  chunkTextForBeautify,
  cleanSlideBullet,
  guardBeautifiedMarkdown,
  isBeautifyTargetSupported,
  outlineToSlides,
  resolveBeautifyApplicability,
  resolveBeautifyOutputTokenBudget,
  resolveBeautifySourceKind,
} from '../formatBeautifyCore';

describe('源格式识别', () => {
  it('文本类源归为 text', () => {
    expect(resolveBeautifySourceKind('.md')).toBe('text');
    expect(resolveBeautifySourceKind('markdown')).toBe('text');
    expect(resolveBeautifySourceKind('TXT')).toBe('text');
    expect(resolveBeautifySourceKind('html')).toBe('text');
  });

  it('docx/pptx/pdf 各自归类', () => {
    expect(resolveBeautifySourceKind('docx')).toBe('docx');
    expect(resolveBeautifySourceKind('pptx')).toBe('pptx');
    expect(resolveBeautifySourceKind('pdf')).toBe('pdf');
  });

  it('非文本源返回 null', () => {
    expect(resolveBeautifySourceKind('png')).toBeNull();
    expect(resolveBeautifySourceKind('zip')).toBeNull();
    expect(resolveBeautifySourceKind('')).toBeNull();
  });
});

describe('目标格式适用性', () => {
  it('文档类目标适用', () => {
    expect(isBeautifyTargetSupported('pptx')).toBe(true);
    expect(isBeautifyTargetSupported('docx')).toBe(true);
    expect(isBeautifyTargetSupported('pdf')).toBe(true);
    expect(isBeautifyTargetSupported('html')).toBe(true);
    expect(isBeautifyTargetSupported('epub')).toBe(true);
  });

  it('媒体/归档类目标不适用', () => {
    expect(isBeautifyTargetSupported('png')).toBe(false);
    expect(isBeautifyTargetSupported('mp4')).toBe(false);
    expect(isBeautifyTargetSupported('zip')).toBe(false);
    expect(isBeautifyTargetSupported('woff2')).toBe(false);
  });

  it('预设名（含分隔符）不适用', () => {
    expect(isBeautifyTargetSupported('merge-pdf')).toBe(false);
    expect(isBeautifyTargetSupported('to_word')).toBe(false);
    expect(isBeautifyTargetSupported('a b')).toBe(false);
  });
});

describe('resolveBeautifyApplicability', () => {
  it('文本源转演示文稿适用', () => {
    expect(resolveBeautifyApplicability({ sourcePath: 'D:/docs/outline.md', target: 'pptx' })).toEqual({
      applicable: true,
      sourceKind: 'text',
      targetExt: 'pptx',
    });
  });

  it('Word 源转 PDF 适用', () => {
    expect(
      resolveBeautifyApplicability({ sourcePath: 'C:\\docs\\report.docx', target: 'pdf' }).applicable,
    ).toBe(true);
  });

  it('演示文稿源转 Markdown 适用', () => {
    expect(
      resolveBeautifyApplicability({ sourcePath: '/tmp/deck.pptx', target: 'md' }).applicable,
    ).toBe(true);
  });

  it('图片源或媒体目标不适用', () => {
    expect(resolveBeautifyApplicability({ sourcePath: 'a.png', target: 'pdf' }).applicable).toBe(false);
    expect(resolveBeautifyApplicability({ sourcePath: 'a.md', target: 'png' }).applicable).toBe(false);
  });
});

describe('分块', () => {
  it('空文本返回空数组', () => {
    expect(chunkTextForBeautify('')).toEqual([]);
  });

  it('短文本单块', () => {
    expect(chunkTextForBeautify('# 标题\n正文')).toEqual(['# 标题\n正文']);
  });

  it('长文本按行分块且不丢内容', () => {
    const line = `${'字'.repeat(100)}\n`;
    const text = line.repeat(300);
    const chunks = chunkTextForBeautify(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
    expect(chunks.every((chunk) => chunk.length <= BEAUTIFY_CHUNK_MAX_CHARS)).toBe(true);
  });

  it('单行超限时硬切', () => {
    const text = 'x'.repeat(BEAUTIFY_CHUNK_MAX_CHARS * 2 + 5);
    const chunks = chunkTextForBeautify(text);
    expect(chunks.join('')).toBe(text);
    expect(chunks.every((chunk) => chunk.length <= BEAUTIFY_CHUNK_MAX_CHARS)).toBe(true);
  });
});

describe('输出 token 预算', () => {
  it('落在上下限之间', () => {
    expect(resolveBeautifyOutputTokenBudget(10)).toBe(2_048);
    expect(resolveBeautifyOutputTokenBudget(4_000)).toBe(3_600);
    expect(resolveBeautifyOutputTokenBudget(1_000_000)).toBe(16_000);
  });
});

describe('美化产出守卫', () => {
  const original = '这是一段用于验证守卫的原文，包含若干完整句子与业务细节，长度足以参与膨胀比计算。';

  it('结构化大纲通过', () => {
    const result = guardBeautifiedMarkdown({
      original,
      beautified: '# 总览\n\n## 要点\n- 关键结论\n- 关键数据',
    });
    expect(result.ok).toBe(true);
  });

  it('空输出拒绝', () => {
    expect(guardBeautifiedMarkdown({ original, beautified: '   ' }).ok).toBe(false);
  });

  it('缺少结构拒绝', () => {
    const result = guardBeautifiedMarkdown({ original, beautified: '只有一段散文本' });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('结构');
  });

  it('整体代码围栏包裹拒绝', () => {
    const result = guardBeautifiedMarkdown({ original, beautified: '```\n# 标题\n- 正文\n```' });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('代码块');
  });

  it('过度膨胀拒绝', () => {
    const beautified = `# 标题\n${'- 编造细节内容\n'.repeat(200)}`;
    const result = guardBeautifiedMarkdown({ original, beautified });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('膨胀');
  });

  it('原文足够长时过短输出拒绝', () => {
    const result = guardBeautifiedMarkdown({ original, beautified: '# 短' });
    expect(result.ok).toBe(false);
  });
});

describe('outlineToSlides', () => {
  it('一级标题作为演示标题，每个二级标题一页', () => {
    const markdown = [
      '# 年度总结',
      '',
      '## 一、增长',
      '- 收入增长 30%',
      '- 用户增长 20%',
      '',
      '## 二、计划',
      '- 扩展海外市场',
      '',
      '### 补充说明',
      '内部备注',
    ].join('\n');
    const result = outlineToSlides(markdown, '兜底标题');
    expect(result.title).toBe('年度总结');
    // info 一级标题生成封面页，每个二级标题各一页
    expect(result.slides).toHaveLength(3);
    expect(result.slides[0].title).toBe('年度总结');
    expect(result.slides[1].title).toBe('一、增长');
    expect(result.slides[1].bullets).toContain('收入增长 30%');
    expect(result.slides[2].bullets).toContain('扩展海外市场');
    // info 三级标题并入当前页要点
    expect(result.slides[2].bullets).toContain('补充说明');
  });

  it('无标题时退化为单页并保留正文', () => {
    const result = outlineToSlides('- 要点一\n- 要点二', '兜底标题');
    expect(result.slides.length).toBeGreaterThan(0);
    expect(result.slides[0].bullets).toContain('要点一');
    expect(result.slides[0].title).toBe('兜底标题');
  });

  it('表格行并入当前页要点', () => {
    const result = outlineToSlides('## 数据\n| a | b |\n| --- | --- |\n| 1 | 2 |', '兜底');
    expect(result.slides[0].bullets.some((text) => text.includes('a / b'))).toBe(true);
    expect(result.slides[0].bullets.some((text) => text.includes('1 / 2'))).toBe(true);
  });

  it('单页要点数量受上限约束', () => {
    const markdown = `## 页\n${Array.from({ length: 20 }, (_item, index) => `- 要点 ${index}`).join('\n')}`;
    const result = outlineToSlides(markdown, '兜底');
    expect(result.slides[0].bullets.length).toBeLessThanOrEqual(8);
  });

  it('cleanSlideBullet 去掉行内标记并折叠空白', () => {
    expect(cleanSlideBullet('**重点** `代码` [链接](https://x)')).toBe('重点 代码 链接');
  });
});
