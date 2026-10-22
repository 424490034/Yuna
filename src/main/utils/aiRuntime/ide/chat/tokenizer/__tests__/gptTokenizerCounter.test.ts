/**
 * OpenAI 族本地精确计数后端单测
 *
 * 覆盖编码选择规则、计数口径与后端契约；计数结果需与词表包官方计数函数完全一致。
 *
 * @jest-environment node
 */
import { countTokens as countCl100k } from 'gpt-tokenizer/encoding/cl100k_base';
import { countTokens as countO200k } from 'gpt-tokenizer/encoding/o200k_base';
import { gptTokenizerCounter, resolveGptEncoding } from '../gptTokenizerCounter';
import type { TokenCountContext } from '../tokenizerTypes';

/** 构造计数上下文 */
function makeContext(modelId: string): TokenCountContext {
  return { modelId };
}

/** 用于比对的真实文本 */
const SAMPLE_TEXT = '计量层计数后端：OpenAI 族使用随包分发的词表本地精确计数，避免网络往返与计费抖动。';

describe('resolveGptEncoding · 编码选择规则', () => {
  it('新代模型命中 o200k_base', () => {
    const modelIds = ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-5', 'o1', 'o3-mini', 'o4-mini'];
    for (const modelId of modelIds) {
      expect({ modelId, encoding: resolveGptEncoding(modelId) }).toEqual({
        modelId,
        encoding: 'o200k_base',
      });
    }
  });

  it('旧代模型命中 cl100k_base', () => {
    const modelIds = ['gpt-4', 'gpt-4-turbo', 'gpt-4-32k', 'gpt-4-0613', 'gpt-3.5-turbo'];
    for (const modelId of modelIds) {
      expect({ modelId, encoding: resolveGptEncoding(modelId) }).toEqual({
        modelId,
        encoding: 'cl100k_base',
      });
    }
  });

  it('未登记的 OpenAI 族模型默认 o200k_base', () => {
    expect(resolveGptEncoding('text-davinci-003')).toBe('o200k_base');
    expect(resolveGptEncoding('gpt-oss-120b')).toBe('o200k_base');
  });

  it('带厂商前缀的模型 id 同样可识别', () => {
    expect(resolveGptEncoding('openai/gpt-4o')).toBe('o200k_base');
    expect(resolveGptEncoding('azure/gpt-4')).toBe('cl100k_base');
  });

  it('模型 id 大小写与首尾空白不影响判定', () => {
    expect(resolveGptEncoding('  GPT-4O  ')).toBe('o200k_base');
    expect(resolveGptEncoding('GPT-4')).toBe('cl100k_base');
  });
});

describe('gptTokenizerCounter · 计数口径', () => {
  it('单段计数与词表包官方计数函数完全一致（o200k_base）', () => {
    const tokens = gptTokenizerCounter.count([SAMPLE_TEXT], makeContext('gpt-4o'));
    expect(tokens).toBe(countO200k(SAMPLE_TEXT));
  });

  it('单段计数与词表包官方计数函数完全一致（cl100k_base）', () => {
    const tokens = gptTokenizerCounter.count([SAMPLE_TEXT], makeContext('gpt-4'));
    expect(tokens).toBe(countCl100k(SAMPLE_TEXT));
  });

  it('多段计数等于各段计数之和', () => {
    const texts = ['第一段文本', '第二段文本', '第三段文本'];
    const expected = texts.reduce((sum, text) => sum + countO200k(text), 0);
    expect(gptTokenizerCounter.count(texts, makeContext('gpt-4o'))).toBe(expected);
  });

  it('空数组返回 0', () => {
    expect(gptTokenizerCounter.count([], makeContext('gpt-4o'))).toBe(0);
  });

  it('空文本段计入 0 个 token', () => {
    expect(gptTokenizerCounter.count([''], makeContext('gpt-4o'))).toBe(0);
  });
});

describe('gptTokenizerCounter · 后端契约', () => {
  it('后端标识、可服务族与计量层级固定', () => {
    expect(gptTokenizerCounter.id).toBe('gpt-tokenizer');
    expect(gptTokenizerCounter.level).toBe('local-exact');
    expect(gptTokenizerCounter.families).toEqual(['openai']);
  });

  it('词表随包分发，恒判定为可用', () => {
    expect(gptTokenizerCounter.isAvailable()).toBe(true);
    expect(gptTokenizerCounter.isAvailable(makeContext('gpt-4o'))).toBe(true);
  });
});
