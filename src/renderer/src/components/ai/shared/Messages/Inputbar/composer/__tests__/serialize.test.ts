// info 序列化/反序列化测试 — 验证 JSONContent 转换逻辑
import { serializeJSONContent } from '../draft/serialize';
import { createComposerDocumentContent } from '../draft/deserialize';

describe('serializeJSONContent', () => {
  it('空文本序列化', () => {
    const result = serializeJSONContent({
      type: 'composerDoc',
      content: [
        {
          type: 'composerParagraph',
          content: [{ type: 'text', text: '' }],
        },
      ],
    });
    expect(result.text).toBe('');
    expect(result.tokens).toEqual([]);
  });

  it('纯文本序列化', () => {
    const result = serializeJSONContent({
      type: 'composerDoc',
      content: [
        {
          type: 'composerParagraph',
          content: [{ type: 'text', text: 'Hello World' }],
        },
      ],
    });
    expect(result.text).toBe('Hello World');
    expect(result.tokens).toEqual([]);
  });
});

describe('createComposerDocumentContent', () => {
  it('纯文本反序列化', () => {
    const result = createComposerDocumentContent('Hello World');
    expect(result.type).toBe('composerDoc');
    expect(result.content).toHaveLength(1);
    expect(result.content?.[0].type).toBe('composerParagraph');
    expect(result.content?.[0].content).toHaveLength(1);
    expect(result.content?.[0].content?.[0].type).toBe('text');
    expect(result.content?.[0].content?.[0].text).toBe('Hello World');
  });

  it('空文本反序列化', () => {
    const result = createComposerDocumentContent('');
    expect(result.type).toBe('composerDoc');
    expect(result.content).toHaveLength(1);
    expect(result.content?.[0].type).toBe('composerParagraph');
  });
});