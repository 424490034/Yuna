/**
 * @jest-environment node
 */
// info finishReasonCore 单测：OpenAI 兼容 finish_reason 归一化（大小写折叠 + 长度停语义）
import { normalizeFinishReason } from '../finishReasonCore';

describe('normalizeFinishReason（finish_reason 归一化）', () => {
  it('Mistral model_length 归为 length 停止（不落 provider error）', () => {
    expect(normalizeFinishReason('model_length')).toEqual({
      unified: 'length',
      raw: 'model_length',
    });
  });

  it.each([
    ['stop', 'stop'],
    ['STOP', 'stop'],
    ['length', 'length'],
    ['MAX_TOKENS', 'length'],
    ['max_tokens', 'length'],
    ['content_filter', 'content-filter'],
    ['tool_calls', 'tool-calls'],
    ['error', 'error'],
  ] as const)('finish_reason %s → unified %s（大小写折叠）', (raw, unified) => {
    expect(normalizeFinishReason(raw)).toEqual({ unified, raw });
  });

  it('未知原因保留 other 并带原始值', () => {
    expect(normalizeFinishReason('recitation')).toEqual({
      unified: 'other',
      raw: 'recitation',
    });
  });

  it('空值归为 other 且无 raw', () => {
    expect(normalizeFinishReason(null)).toEqual({ unified: 'other', raw: undefined });
    expect(normalizeFinishReason(undefined)).toEqual({ unified: 'other', raw: undefined });
  });
});
