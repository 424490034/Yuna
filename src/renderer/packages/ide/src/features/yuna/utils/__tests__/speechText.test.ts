import { stripMarkdownForSpeech } from '../speechText';

describe('stripMarkdownForSpeech', () => {
  it('移除标题、加粗、行内代码与链接语法', () => {
    const input = '# 标题\n\n这是 **重点** 和 `code`，参见[文档](https://example.com)。';
    expect(stripMarkdownForSpeech(input)).toBe('标题\n这是 重点 和 code，参见文档。');
  });

  it('整体移除围栏代码块', () => {
    const input = '开始\n```ts\nconst a = 1;\n```\n结束';
    expect(stripMarkdownForSpeech(input)).toBe('开始\n结束');
  });

  it('移除引用、列表与分隔线符号', () => {
    const input = '> 引用\n\n- 第一项\n1. 第二项\n\n---\n\n收尾';
    expect(stripMarkdownForSpeech(input)).toBe('引用\n第一项\n第二项\n收尾');
  });

  it('图片保留 alt 文本，表格去掉管道符', () => {
    const input = '![示意图](a.png)\n\n| 列一 | 列二 |\n| --- | --- |';
    expect(stripMarkdownForSpeech(input)).toBe('示意图\n列一 列二\n--- ---');
  });

  it('空输入与纯文本保持稳定', () => {
    expect(stripMarkdownForSpeech('')).toBe('');
    expect(stripMarkdownForSpeech('普通文本内容')).toBe('普通文本内容');
  });
});
