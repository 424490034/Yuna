// info 引用规范化测试
// info 验证各 provider 原始引用数据到统一 citation part 的转换
import {
  normalizeAnthropicCitations,
  normalizeCitations,
  normalizeGeminiCitations,
  normalizeOpenAICitations,
} from '../adapters/converters/citationNormalizer';

describe('normalizeAnthropicCitations', () => {
  // info 正常数组转换为 citation part
  it('should convert anthropic citations to citation parts', () => {
    const citations = [
      {
        title: 'Anthropic Docs',
        url: 'https://docs.anthropic.com',
        content: 'cited text here',
        start: 0,
        end: 10,
      },
    ];

    const result = normalizeAnthropicCitations(citations);

    expect(result).toEqual([
      {
        type: 'citation',
        title: 'Anthropic Docs',
        url: 'https://docs.anthropic.com',
        content: 'cited text here',
      },
    ]);
  });

  // info cited_text 字段映射为 content
  it('should map cited_text field to content', () => {
    const citations = [
      {
        title: 'Source',
        url: 'https://example.com',
        cited_text: 'original cited text',
      },
    ];

    const result = normalizeAnthropicCitations(citations);

    expect(result[0].content).toBe('original cited text');
  });

  // info content 字段在 cited_text 缺失时作为回退
  it('should fall back to content field when cited_text absent', () => {
    const citations = [
      {
        title: 'Source',
        url: 'https://example.com',
        content: 'content field',
      },
    ];

    const result = normalizeAnthropicCitations(citations);

    expect(result[0].content).toBe('content field');
  });

  // info 无效项被过滤
  it('should filter out invalid entries', () => {
    const citations = [
      { title: 'Valid', url: 'https://valid.com' },
      null,
      'not an object',
      { start: 0, end: 5 },
      { title: '', url: '' },
    ];

    const result = normalizeAnthropicCitations(citations);

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Valid');
  });

  // info 按 url 去重
  it('should deduplicate by url', () => {
    const citations = [
      { title: 'First', url: 'https://example.com' },
      { title: 'Second', url: 'https://example.com' },
      { title: 'Third', url: 'https://other.com' },
    ];

    const result = normalizeAnthropicCitations(citations);

    expect(result).toHaveLength(2);
    expect(result[0].title).toBe('First');
    expect(result[1].title).toBe('Third');
  });

  // info 无 url 的项保留且不去重
  it('should keep entries without url', () => {
    const citations = [
      { title: 'NoUrl1', content: 'a' },
      { title: 'NoUrl2', content: 'b' },
    ];

    const result = normalizeAnthropicCitations(citations);

    expect(result).toHaveLength(2);
  });

  // info 非数组输入返回空数组
  it('should return empty array for non-array input', () => {
    expect(normalizeAnthropicCitations(undefined)).toEqual([]);
    expect(normalizeAnthropicCitations(null)).toEqual([]);
    expect(normalizeAnthropicCitations({})).toEqual([]);
    expect(normalizeAnthropicCitations('string')).toEqual([]);
  });

  // info 有 url 无 title 时用 hostname 回退
  it('should fallback title to hostname when only url present', () => {
    const citations = [{ url: 'https://docs.anthropic.com/page' }];

    const result = normalizeAnthropicCitations(citations);

    expect(result[0].title).toBe('docs.anthropic.com');
    expect(result[0].url).toBe('https://docs.anthropic.com/page');
  });
});

describe('normalizeGeminiCitations', () => {
  // info groundingChunks 转换为 citation part
  it('should convert gemini groundingChunks to citation parts', () => {
    const groundingMetadata = {
      webSearchQueries: ['query'],
      groundingChunks: [
        { web: { uri: 'https://example.com', title: 'Example' } },
        { web: { uri: 'https://other.com', title: 'Other' } },
      ],
    };

    const result = normalizeGeminiCitations(groundingMetadata);

    expect(result).toEqual([
      { type: 'citation', title: 'Example', url: 'https://example.com' },
      { type: 'citation', title: 'Other', url: 'https://other.com' },
    ]);
  });

  // info web.uri 映射为 url
  it('should map web.uri to url', () => {
    const result = normalizeGeminiCitations({
      groundingChunks: [{ web: { uri: 'https://gemini.google.com' } }],
    });

    expect(result[0].url).toBe('https://gemini.google.com');
    expect(result[0].title).toBe('gemini.google.com');
  });

  // info 无 web 字段的 chunk 被跳过
  it('should skip chunks without web field', () => {
    const result = normalizeGeminiCitations({
      groundingChunks: [
        { web: { uri: 'https://valid.com', title: 'Valid' } },
        { other: {} },
        null,
        'invalid',
      ],
    });

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Valid');
  });

  // info 无 groundingChunks 返回空
  it('should return empty when groundingChunks absent', () => {
    expect(normalizeGeminiCitations({ webSearchQueries: ['q'] })).toEqual([]);
    expect(normalizeGeminiCitations({})).toEqual([]);
  });

  // info 非对象输入返回空
  it('should return empty array for non-object input', () => {
    expect(normalizeGeminiCitations(undefined)).toEqual([]);
    expect(normalizeGeminiCitations(null)).toEqual([]);
    expect(normalizeGeminiCitations([])).toEqual([]);
    expect(normalizeGeminiCitations('string')).toEqual([]);
  });

  // info 去重
  it('should deduplicate by url', () => {
    const result = normalizeGeminiCitations({
      groundingChunks: [
        { web: { uri: 'https://dup.com', title: 'A' } },
        { web: { uri: 'https://dup.com', title: 'B' } },
      ],
    });

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('A');
  });
});

describe('normalizeOpenAICitations', () => {
  // info url_citation annotations 转换
  it('should convert openai url_citation annotations', () => {
    const annotations = [
      {
        type: 'url_citation',
        url_citation: {
          url: 'https://openai.com',
          title: 'OpenAI',
          start_index: 0,
          end_index: 5,
        },
      },
    ];

    const result = normalizeOpenAICitations(annotations);

    expect(result).toEqual([
      { type: 'citation', title: 'OpenAI', url: 'https://openai.com' },
    ]);
  });

  // info 非 url_citation 类型被过滤
  it('should filter out non-url_citation annotations', () => {
    const annotations = [
      { type: 'url_citation', url_citation: { url: 'https://keep.com', title: 'Keep' } },
      { type: 'other_type', url_citation: { url: 'https://drop.com', title: 'Drop' } },
      { type: 'url_citation' },
      { type: 'url_citation', url_citation: null },
    ];

    const result = normalizeOpenAICitations(annotations);

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Keep');
  });

  // info 无 title 时用 hostname 回退
  it('should fallback title to hostname', () => {
    const annotations = [
      {
        type: 'url_citation',
        url_citation: { url: 'https://platform.openai.com/docs' },
      },
    ];

    const result = normalizeOpenAICitations(annotations);

    expect(result[0].title).toBe('platform.openai.com');
  });

  // info 非数组输入返回空
  it('should return empty array for non-array input', () => {
    expect(normalizeOpenAICitations(undefined)).toEqual([]);
    expect(normalizeOpenAICitations(null)).toEqual([]);
    expect(normalizeOpenAICitations({})).toEqual([]);
    expect(normalizeOpenAICitations('string')).toEqual([]);
  });

  // info 去重
  it('should deduplicate by url', () => {
    const annotations = [
      { type: 'url_citation', url_citation: { url: 'https://dup.com', title: 'A' } },
      { type: 'url_citation', url_citation: { url: 'https://dup.com', title: 'B' } },
    ];

    const result = normalizeOpenAICitations(annotations);

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('A');
  });
});

describe('normalizeCitations', () => {
  // info 按 provider 分发到 anthropic
  it('should dispatch to anthropic normalizer', () => {
    const raw = [{ title: 'A', url: 'https://a.com' }];

    const result = normalizeCitations(raw, 'anthropic');

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('A');
  });

  // info 按 provider 分发到 gemini
  it('should dispatch to gemini normalizer', () => {
    const raw = {
      groundingChunks: [{ web: { uri: 'https://g.com', title: 'G' } }],
    };

    const result = normalizeCitations(raw, 'gemini');

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('G');
  });

  // info 'google' 别名分发到 gemini
  it('should treat google as gemini provider', () => {
    const raw = {
      groundingChunks: [{ web: { uri: 'https://g.com', title: 'G' } }],
    };

    const result = normalizeCitations(raw, 'google');

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('G');
  });

  // info 按 provider 分发到 openai
  it('should dispatch to openai normalizer', () => {
    const raw = [
      { type: 'url_citation', url_citation: { url: 'https://o.com', title: 'O' } },
    ];

    const result = normalizeCitations(raw, 'openai');

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('O');
  });

  // info provider 大小写不敏感
  it('should be case-insensitive for provider', () => {
    const raw = [{ title: 'A', url: 'https://a.com' }];

    const result = normalizeCitations(raw, 'Anthropic');

    expect(result).toHaveLength(1);
  });

  // info 未知 provider 返回空数组
  it('should return empty array for unknown provider', () => {
    expect(normalizeCitations([{ title: 'x' }], 'unknown')).toEqual([]);
    expect(normalizeCitations([{ title: 'x' }], '')).toEqual([]);
  });
});
