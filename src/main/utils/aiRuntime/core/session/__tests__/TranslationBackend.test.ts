/**
 * @jest-environment node
 */
// info TranslationBackend 单元测试
// info 测试翻译结果缓存、查询、清除、注入 data-translation part

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { TranslationBackend } from '../TranslationBackend';
import type { PersistentMessage, PersistentMessagePart } from '../types';

// info 辅助：构造一条包含 parts 的 PersistentMessage
function makeMessage(parts: PersistentMessagePart[]): PersistentMessage {
  return {
    id: 'msg-1',
    topicId: 'topic-1',
    role: 'assistant',
    content: '原始内容',
    parts,
    status: 'complete',
    createdAt: Date.now(),
  };
}

// info AC-01: storeTranslation + getTranslation
describe('TranslationBackend storeTranslation / getTranslation', () => {
  // info 测试用例 1: storeTranslation 后 getTranslation 应返回相同条目
  it('storeTranslation 后 getTranslation 应返回缓存条目', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    const entry = backend.getTranslation('part-1', 'en');
    expect(entry).toBeDefined();
    expect(entry!.messagePartId).toBe('part-1');
    expect(entry!.targetLang).toBe('en');
    expect(entry!.sourceText).toBe('你好');
    expect(entry!.translatedText).toBe('Hello');
    expect(entry!.createdAt).toBeGreaterThan(0);
  });

  // info 测试用例 2: 未存储的翻译应返回 undefined
  it('未存储的翻译应返回 undefined', () => {
    const backend = new TranslationBackend();

    expect(backend.getTranslation('part-1', 'en')).toBeUndefined();
  });

  // info 测试用例 3: 相同 messagePartId 不同 targetLang 应分别缓存
  it('相同 messagePartId 不同 targetLang 应分别缓存', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');
    backend.storeTranslation('part-1', 'ja', '你好', 'こんにちは');

    expect(backend.getTranslation('part-1', 'en')!.translatedText).toBe('Hello');
    expect(backend.getTranslation('part-1', 'ja')!.translatedText).toBe('こんにちは');
  });

  // info 测试用例 4: 重复 storeTranslation 应覆盖旧条目
  it('重复 storeTranslation 应覆盖旧条目', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hi');
    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    const entry = backend.getTranslation('part-1', 'en');
    expect(entry!.translatedText).toBe('Hello');
  });
});

// info AC-02: hasTranslation
describe('TranslationBackend hasTranslation', () => {
  // info 测试用例 5: 已存储的翻译应返回 true
  it('已存储的翻译应返回 true', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    expect(backend.hasTranslation('part-1', 'en')).toBe(true);
  });

  // info 测试用例 6: 未存储的翻译应返回 false
  it('未存储的翻译应返回 false', () => {
    const backend = new TranslationBackend();

    expect(backend.hasTranslation('part-1', 'en')).toBe(false);
  });

  // info 测试用例 7: 仅 messagePartId 匹配但 targetLang 不匹配应返回 false
  it('仅 messagePartId 匹配但 targetLang 不匹配应返回 false', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    expect(backend.hasTranslation('part-1', 'ja')).toBe(false);
  });
});

// info AC-03: clearTranslation
describe('TranslationBackend clearTranslation', () => {
  // info 测试用例 8: 无参数清除所有翻译
  it('无参数调用应清除所有翻译', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');
    backend.storeTranslation('part-2', 'ja', '世界', '世界');

    backend.clearTranslation();

    expect(backend.getTranslation('part-1', 'en')).toBeUndefined();
    expect(backend.getTranslation('part-2', 'ja')).toBeUndefined();
    expect(backend.getSupportedLanguages()).toHaveLength(0);
  });

  // info 测试用例 9: 仅指定 messagePartId 应清除该消息的所有语言翻译
  it('仅指定 messagePartId 应清除该消息的所有语言翻译', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');
    backend.storeTranslation('part-1', 'ja', '你好', 'こんにちは');
    backend.storeTranslation('part-2', 'en', '世界', 'World');

    backend.clearTranslation('part-1');

    expect(backend.getTranslation('part-1', 'en')).toBeUndefined();
    expect(backend.getTranslation('part-1', 'ja')).toBeUndefined();
    expect(backend.getTranslation('part-2', 'en')).toBeDefined();
  });

  // info 测试用例 10: 指定 messagePartId + targetLang 应仅清除特定翻译
  it('指定 messagePartId + targetLang 应仅清除特定翻译', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');
    backend.storeTranslation('part-1', 'ja', '你好', 'こんにちは');

    backend.clearTranslation('part-1', 'en');

    expect(backend.getTranslation('part-1', 'en')).toBeUndefined();
    expect(backend.getTranslation('part-1', 'ja')).toBeDefined();
  });

  // info 测试用例 11: 清除不存在的翻译应为无害操作
  it('清除不存在的翻译应为无害操作', () => {
    const backend = new TranslationBackend();

    expect(() => backend.clearTranslation('nonexistent', 'en')).not.toThrow();
    expect(() => backend.clearTranslation()).not.toThrow();
  });
});

// info AC-04: getTranslationsForMessage
describe('TranslationBackend getTranslationsForMessage', () => {
  // info 测试用例 12: 返回指定消息的所有语言翻译
  it('应返回指定消息的所有语言翻译', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');
    backend.storeTranslation('part-1', 'ja', '你好', 'こんにちは');
    backend.storeTranslation('part-2', 'en', '世界', 'World');

    const entries = backend.getTranslationsForMessage('part-1');

    expect(entries).toHaveLength(2);
    const langs = entries.map((e) => e.targetLang).sort();
    expect(langs).toEqual(['en', 'ja']);
  });

  // info 测试用例 13: 无翻译的消息应返回空数组
  it('无翻译的消息应返回空数组', () => {
    const backend = new TranslationBackend();

    const entries = backend.getTranslationsForMessage('nonexistent');

    expect(entries).toEqual([]);
  });
});

// info AC-05: getSupportedLanguages
describe('TranslationBackend getSupportedLanguages', () => {
  // info 测试用例 14: 返回所有已缓存的目标语言（去重）
  it('应返回所有已缓存的目标语言（去重）', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');
    backend.storeTranslation('part-1', 'ja', '你好', 'こんにちは');
    backend.storeTranslation('part-2', 'en', '世界', 'World');

    const langs = backend.getSupportedLanguages().sort();

    expect(langs).toEqual(['en', 'ja']);
  });

  // info 测试用例 15: 无翻译时应返回空数组
  it('无翻译时应返回空数组', () => {
    const backend = new TranslationBackend();

    expect(backend.getSupportedLanguages()).toEqual([]);
  });
});

// info AC-06: injectTranslationPart - 将翻译以 data-translation part 注入消息
describe('TranslationBackend injectTranslationPart', () => {
  // info 测试用例 16: 应将翻译注入为新的 data-translation part
  it('应将翻译注入为新的 data-translation part', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    const message = makeMessage([{ type: 'text', text: '你好' }]);

    const injected = backend.injectTranslationPart(message, 'part-1', 'en');

    expect(injected.parts).toHaveLength(2);
    const translationPart = injected.parts!.find((p) => p.type === 'data-translation');
    expect(translationPart).toBeDefined();
    expect(translationPart!.type).toBe('data-translation');
    if (translationPart!.type === 'data-translation') {
      expect(translationPart!.sourceText).toBe('你好');
      expect(translationPart!.translatedText).toBe('Hello');
      expect(translationPart!.targetLanguage).toBe('en');
    }
  });

  // info 测试用例 17: 注入新翻译时应替换已有的 data-translation part
  it('注入新翻译时应替换已有的 data-translation part', () => {
    const backend = new TranslationBackend();

    const existingPart: PersistentMessagePart = {
      type: 'data-translation',
      sourceText: '旧文本',
      translatedText: 'Old text',
      targetLanguage: 'en',
    };

    const message = makeMessage([
      { type: 'text', text: '你好' },
      existingPart,
    ]);

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    const injected = backend.injectTranslationPart(message, 'part-1', 'en');

    const translationParts = injected.parts!.filter((p) => p.type === 'data-translation');
    expect(translationParts).toHaveLength(1);
    if (translationParts[0].type === 'data-translation') {
      expect(translationParts[0].translatedText).toBe('Hello');
    }
  });

  // info 测试用例 18: 无缓存翻译时应原样返回消息
  it('无缓存翻译时应原样返回消息', () => {
    const backend = new TranslationBackend();

    const message = makeMessage([{ type: 'text', text: '你好' }]);

    const injected = backend.injectTranslationPart(message, 'part-1', 'en');

    expect(injected.parts).toHaveLength(1);
    expect(injected.parts![0].type).toBe('text');
  });

  // info 测试用例 19: 注入翻译应保留消息原有非翻译 part
  it('注入翻译应保留消息原有非翻译 part', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    const message = makeMessage([
      { type: 'text', text: '你好' },
      { type: 'reasoning', text: '思考中' },
    ]);

    const injected = backend.injectTranslationPart(message, 'part-1', 'en');

    expect(injected.parts).toHaveLength(3);
    const types = injected.parts!.map((p) => p.type);
    expect(types).toContain('text');
    expect(types).toContain('reasoning');
    expect(types).toContain('data-translation');
  });

  // info 测试用例 20: 注入翻译应支持可选的 sourceLanguage
  it('注入翻译应支持可选的 sourceLanguage', () => {
    const backend = new TranslationBackend();

    backend.storeTranslation('part-1', 'en', '你好', 'Hello');

    const message = makeMessage([{ type: 'text', text: '你好' }]);

    const injected = backend.injectTranslationPart(message, 'part-1', 'en', 'zh');

    const translationPart = injected.parts!.find((p) => p.type === 'data-translation');
    if (translationPart!.type === 'data-translation') {
      expect(translationPart!.sourceLanguage).toBe('zh');
    }
  });
});
