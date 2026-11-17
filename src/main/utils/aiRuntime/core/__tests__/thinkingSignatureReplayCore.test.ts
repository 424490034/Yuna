/**
 * @jest-environment node
 */
// info 思考签名生命周期（采集 / 合并 / 校验 / 回放降级）测试

import {
  buildGeminiExtraContentSignature,
  collectThinkingSignatures,
  describeThinkingSignatureForLog,
  mergeThinkingSignatures,
  planThinkingSignatureReplay,
  readGeminiExtraContentSignature,
  readGeminiMessageSignature,
  validateThinkingSignature,
} from '../thinkingSignatureReplayCore';

// info 采集一轮内的多来源签名
function collectTurn(turnId: string, modelId: string, signatures: string[]) {
  return collectThinkingSignatures({
    turnId,
    modelId,
    sources: signatures.map((signature, index) => ({
      kind: 'gemini-thought-signature' as const,
      signature,
      order: index,
    })),
  });
}

describe('collectThinkingSignatures', () => {
  it('按来源采集并保留轮次与顺序，缺失签名直接跳过', () => {
    const records = collectThinkingSignatures({
      turnId: 'turn-1',
      modelId: 'gemini-3-pro',
      sources: [
        { kind: 'gemini-thought-signature', signature: 'sig-a', order: 0 },
        { kind: 'gemini-extra-content', signature: '', order: 1 },
        { kind: 'gemini-message-signature', signature: 'sig-b', order: 2 },
      ],
    });

    expect(records).toHaveLength(2);
    expect(records.map((record) => record.signature)).toEqual(['sig-a', 'sig-b']);
    expect(records.every((record) => record.turnId === 'turn-1')).toBe(true);
    expect(records.every((record) => record.modelId === 'gemini-3-pro')).toBe(true);
  });
});

describe('mergeThinkingSignatures', () => {
  it('同轮同来源后到覆盖先到，异轮签名互不覆盖', () => {
    const first = collectTurn('turn-1', 'gemini-3-pro', ['old']);
    const second = collectTurn('turn-1', 'gemini-3-pro', ['new']);
    const otherTurn = collectTurn('turn-2', 'gemini-3-pro', ['other']);

    const merged = mergeThinkingSignatures([...first, ...otherTurn], second);

    expect(merged.filter((record) => record.turnId === 'turn-1')).toHaveLength(1);
    expect(merged.find((record) => record.turnId === 'turn-1')?.signature).toBe('new');
    expect(merged.find((record) => record.turnId === 'turn-2')?.signature).toBe('other');
  });
});

describe('validateThinkingSignature', () => {
  it('同模型且签名非空时通过', () => {
    const [record] = collectTurn('turn-1', 'gemini-3-pro', ['sig']);

    expect(validateThinkingSignature(record!, 'gemini-3-pro')).toEqual({ valid: true });
  });

  it('签发模型不一致时判定失配', () => {
    const [record] = collectTurn('turn-1', 'gemini-3-pro', ['sig']);

    expect(validateThinkingSignature(record!, 'claude-sonnet-4-6')).toEqual({
      valid: false,
      reason: 'model-mismatch',
    });
  });
});

describe('planThinkingSignatureReplay', () => {
  it('正常回放：按目标顺序带上匹配签名', () => {
    const records = [...collectTurn('turn-1', 'gemini-3-pro', ['sig-1']), ...collectTurn('turn-2', 'gemini-3-pro', ['sig-2'])];
    const result = planThinkingSignatureReplay({
      records,
      targets: [
        { turnId: 'turn-1', order: 0, text: 'first' },
        { turnId: 'turn-2', order: 0, text: 'second' },
      ],
      currentModelId: 'gemini-3-pro',
    });

    expect(result.replayedCount).toBe(2);
    expect(result.degradedCount).toBe(0);
    expect(result.blocks.map((block) => block.signature)).toEqual(['sig-1', 'sig-2']);
    expect(result.blocks.map((block) => block.text)).toEqual(['first', 'second']);
  });

  it('签名缺失时降级为无签名块且不抛错', () => {
    const result = planThinkingSignatureReplay({
      records: [],
      targets: [{ turnId: 'turn-1', order: 0, text: 'keep text' }],
      currentModelId: 'gemini-3-pro',
    });

    expect(result.degradedCount).toBe(1);
    expect(result.blocks[0]).toMatchObject({
      text: 'keep text',
      degraded: true,
      degradeReason: 'missing',
    });
    expect(result.blocks[0]?.signature).toBeUndefined();
  });

  it('跨模型失配时丢弃签名但保留正文', () => {
    const records = collectTurn('turn-1', 'gemini-3-pro', ['sig']);
    const result = planThinkingSignatureReplay({
      records,
      targets: [{ turnId: 'turn-1', order: 0, text: 'keep text' }],
      currentModelId: 'claude-sonnet-4-6',
    });

    expect(result.degradedCount).toBe(1);
    expect(result.blocks[0]?.degradeReason).toBe('model-mismatch');
    expect(result.blocks[0]?.signature).toBeUndefined();
    expect(result.blocks[0]?.text).toBe('keep text');
  });

  it('显式关闭 base64 签名时不回放签名', () => {
    const records = collectTurn('turn-1', 'gemini-3-pro', ['sig']);
    const result = planThinkingSignatureReplay({
      records,
      targets: [{ turnId: 'turn-1', order: 0, text: 'text' }],
      currentModelId: 'gemini-3-pro',
      base64Skip: true,
    });

    expect(result.blocks[0]?.signature).toBeUndefined();
    expect(result.blocks[0]?.degradeReason).toBe('signature-skipped');
  });

  it('跨轮不串用签名：目标顺序决定回放顺序', () => {
    const records = [...collectTurn('turn-a', 'gemini-3-pro', ['sig-a']), ...collectTurn('turn-b', 'gemini-3-pro', ['sig-b'])];
    const result = planThinkingSignatureReplay({
      records,
      targets: [
        { turnId: 'turn-b', order: 0, text: 'b' },
        { turnId: 'turn-c', order: 0, text: 'c' },
        { turnId: 'turn-a', order: 0, text: 'a' },
      ],
      currentModelId: 'gemini-3-pro',
    });

    expect(result.blocks[0]?.signature).toBe('sig-b');
    expect(result.blocks[1]?.degradeReason).toBe('missing');
    expect(result.blocks[2]?.signature).toBe('sig-a');
  });
});

describe('签名日志脱敏', () => {
  it('日志描述只包含类别与签发模型，不泄露签名值', () => {
    const [record] = collectTurn('turn-1', 'gemini-3-pro', ['opaque-secret']);

    const description = describeThinkingSignatureForLog(record!);

    expect(description).toContain('gemini-thought-signature');
    expect(description).toContain('gemini-3-pro');
    expect(description).not.toContain('opaque-secret');
  });
});

describe('Gemini extra_content / 消息级签名字段', () => {
  it('读取 google 与 vertex 命名空间签名', () => {
    expect(readGeminiExtraContentSignature({ google: { thought_signature: 'g-sig' } })).toEqual({
      namespace: 'google',
      signature: 'g-sig',
    });
    expect(readGeminiExtraContentSignature({ vertex: { thought_signature: 'v-sig' } })).toEqual({
      namespace: 'vertex',
      signature: 'v-sig',
    });
    expect(readGeminiExtraContentSignature({ other: { thought_signature: 'x' } })).toBeUndefined();
  });

  it('构造 extra_content 签名对象', () => {
    expect(buildGeminiExtraContentSignature('google', 'sig')).toEqual({
      google: { thought_signature: 'sig' },
    });
  });

  it('读取消息级签名别名', () => {
    expect(readGeminiMessageSignature({ thinking_signature: 'sig' })).toEqual({
      field: 'thinking_signature',
      signature: 'sig',
    });
    expect(readGeminiMessageSignature({ thought_signature: 'sig' })).toEqual({
      field: 'thought_signature',
      signature: 'sig',
    });
    expect(readGeminiMessageSignature({ reasoning_signature: 'sig' })).toEqual({
      field: 'reasoning_signature',
      signature: 'sig',
    });
    expect(readGeminiMessageSignature({})).toBeUndefined();
  });
});
