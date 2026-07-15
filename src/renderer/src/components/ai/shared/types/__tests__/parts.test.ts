/**
 * @jest-environment node
 */
// info YuanMessagePart 联合类型测试
// info 验证 DataTranslationPart 已纳入联合类型，消除类型逃逸

import type { YuanMessagePart, DataTranslationPart } from '../parts';

// info AC-01: DataTranslationPart 可赋值给 YuanMessagePart
describe('YuanMessagePart 联合类型', () => {
  // info 测试用例: DataTranslationPart 可赋值给 YuanMessagePart
  it('DataTranslationPart 应可赋值给 YuanMessagePart', () => {
    // info 构造合法的 DataTranslationPart 对象
    const part: DataTranslationPart = {
      id: 'test-dt-1',
      type: 'data-translation',
      timestamp: Date.now(),
      sourceText: 'Hello',
      translatedText: '你好',
      targetLanguage: 'zh',
      sourceLanguage: 'en',
    };

    // info 赋值给联合类型变量（类型检查通过即证明已纳入联合）
    const unionPart: YuanMessagePart = part;

    // info 运行时验证判别属性
    expect(unionPart.type).toBe('data-translation');
  });

  // info 测试用例: data-translation type 可在 switch 中被窄化
  it('data-translation type 可被 switch 窄化', () => {
    const part: YuanMessagePart = {
      id: 'test-dt-2',
      type: 'data-translation',
      timestamp: Date.now(),
      sourceText: 'source',
      translatedText: 'translated',
      targetLanguage: 'ja',
    };

    // info switch 窄化验证
    let result = '';
    switch (part.type) {
      case 'data-translation':
        result = part.translatedText;
        break;
      default:
        result = 'unknown';
    }

    expect(result).toBe('translated');
  });
});
