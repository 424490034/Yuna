/**
 * formatCleanCore 单测 — 阶段判定、提示词、保真守卫与分块
 */

import {
  buildFormatCleanSystemPrompt,
  buildFormatCleanUserPrompt,
  chunkTextForClean,
  diceSimilarity,
  extOfPath,
  guardCleanedText,
  normalizeExt,
  resolveFormatCleanStage,
  stripHtmlTags,
  stripMarkdownMarkers,
} from '../formatCleanCore';

describe('扩展名归一', () => {
  it('normalizeExt 去点与非法字符', () => {
    expect(normalizeExt('.PDF')).toBe('pdf');
    expect(normalizeExt('docx')).toBe('docx');
    expect(normalizeExt('tar.gz')).toBe('gz');
    expect(normalizeExt('')).toBe('');
  });

  it('extOfPath 取最后一段扩展名', () => {
    expect(extOfPath('D:/a/b/note.md')).toBe('md');
    expect(extOfPath('C:\\a\\b\\doc.PDF')).toBe('pdf');
    expect(extOfPath('noext')).toBe('');
  });
});

describe('resolveFormatCleanStage', () => {
  it('文本源走前置清洗', () => {
    expect(resolveFormatCleanStage({ sourcePath: 'a.md', target: 'pdf' })).toEqual({
      stage: 'pre',
      mode: 'same-format',
    });
    expect(resolveFormatCleanStage({ sourcePath: 'a.txt', target: 'docx' }).stage).toBe('pre');
    expect(resolveFormatCleanStage({ sourcePath: 'a.html', target: 'pdf' }).stage).toBe('pre');
  });

  it('二进制源到文本目标走后置清洗', () => {
    expect(resolveFormatCleanStage({ sourcePath: 'a.pdf', target: 'txt' })).toEqual({
      stage: 'post',
      mode: 'same-format',
    });
    expect(resolveFormatCleanStage({ sourcePath: 'a.docx', target: 'md' }).stage).toBe('post');
  });

  it('二进制源到 docx 走后置 Markdown 清洗', () => {
    expect(resolveFormatCleanStage({ sourcePath: 'a.pdf', target: 'docx' })).toEqual({
      stage: 'post',
      mode: 'markdown',
    });
  });

  it('图片/音视频/预设不清洗', () => {
    expect(resolveFormatCleanStage({ sourcePath: 'a.pdf', target: 'png' }).stage).toBe('none');
    expect(resolveFormatCleanStage({ sourcePath: 'a.mp4', target: 'gif' }).stage).toBe('none');
    expect(resolveFormatCleanStage({ sourcePath: 'a.pdf', target: 'merge-pdf' }).stage).toBe('none');
  });
});

describe('提示词契约', () => {
  it('同格式模式强调不改内容', () => {
    const prompt = buildFormatCleanSystemPrompt('same-format');
    expect(prompt).toContain('不新增、删除、改写');
    expect(prompt).toContain('与输入完全相同的文档格式');
  });

  it('Markdown 模式要求规范 Markdown', () => {
    expect(buildFormatCleanSystemPrompt('markdown')).toContain('规范 Markdown');
  });

  it('用户提示包裹原文', () => {
    const prompt = buildFormatCleanUserPrompt({ mode: 'same-format', ext: 'md', text: '# 标题' });
    expect(prompt).toContain('----- 原文开始 -----');
    expect(prompt).toContain('# 标题');
    expect(prompt).toContain('保持内容完全不变');
  });
});

describe('内容保真守卫', () => {
  it('相同内容通过', () => {
    const result = guardCleanedText({ original: '第一段\n\n第二段', cleaned: '第一段\n\n第二段', mode: 'same-format' });
    expect(result.ok).toBe(true);
    expect(result.similarity).toBe(1);
  });

  it('Markdown 结构标记不影响判定', () => {
    const result = guardCleanedText({
      original: '标题\n正文一\n正文二',
      cleaned: '# 标题\n\n- 正文一\n- 正文二',
      mode: 'markdown',
    });
    expect(result.ok).toBe(true);
  });

  it('HTML 标签不影响判定', () => {
    expect(stripHtmlTags('<p>正文</p><script>x</script>')).toContain('正文');
    const result = guardCleanedText({
      original: '<p>正文</p>',
      cleaned: '<div>正文</div>',
      mode: 'same-format',
    });
    expect(result.ok).toBe(true);
  });

  it('正文被大幅删改时拒绝', () => {
    const result = guardCleanedText({
      original: '这是一段很长的正文内容，包含多个句子和细节，用于验证守卫。',
      cleaned: '很短',
      mode: 'same-format',
    });
    expect(result.ok).toBe(false);
  });

  it('空结果拒绝', () => {
    expect(guardCleanedText({ original: '正文', cleaned: '   ', mode: 'same-format' }).ok).toBe(false);
  });

  it('HTML 输出退化为纯文本时拒绝', () => {
    const result = guardCleanedText({
      original: '<p>正文</p>',
      cleaned: '正文',
      mode: 'same-format',
      ext: 'html',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('HTML');
  });

  it('Markdown 整体被代码围栏包裹时拒绝', () => {
    const result = guardCleanedText({
      original: '# 标题\n正文',
      cleaned: '```\n# 标题\n正文\n```',
      mode: 'same-format',
      ext: 'md',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('代码块');
  });
});

describe('分块与相似度', () => {
  it('短文本单块', () => {
    expect(chunkTextForClean('abc', 'same-format')).toEqual(['abc']);
  });

  it('长文本分块不丢内容', () => {
    const text = `${'a'.repeat(5_000)}\n${'b'.repeat(5_000)}\n`;
    const chunks = chunkTextForClean(text, 'same-format');
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
  });

  it('Dice 相似度边界', () => {
    expect(diceSimilarity('', '')).toBe(1);
    expect(diceSimilarity('abc', '')).toBe(0);
    expect(diceSimilarity('abcd', 'abcd')).toBe(1);
  });

  it('stripMarkdownMarkers 去掉结构标记', () => {
    expect(stripMarkdownMarkers('# 标题\n- 列表')).toContain('标题');
    expect(stripMarkdownMarkers('# 标题\n- 列表')).not.toContain('#');
  });
});
