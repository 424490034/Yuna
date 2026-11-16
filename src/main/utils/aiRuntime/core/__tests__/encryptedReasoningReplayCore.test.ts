/**
 * encryptedReasoningReplayCore 测试：密文识别 / 拒绝分类 / 剔除 / 陈旧登记
 *
 * @jest-environment node
 */

import {
  createStaleEncryptedReasoningRegistry,
  inputReplaysEncryptedReasoning,
  isEncryptedReasoningItem,
  isRefusedEncryptedReasoningError,
  resolveEncryptedReasoningRetryDecision,
  stripEncryptedReasoningFromInput,
} from '../encryptedReasoningReplayCore';

/** 加密推理项 */
function blob(id: string, content = `blob-${id}`): Record<string, unknown> {
  return { type: 'reasoning', id, encrypted_content: content };
}

describe('isEncryptedReasoningItem / inputReplaysEncryptedReasoning', () => {
  it('只识别 reasoning 且带字符串密文的项', () => {
    expect(isEncryptedReasoningItem(blob('rs_1'))).toBe(true);
    expect(isEncryptedReasoningItem({ type: 'reasoning', encrypted_content: '' })).toBe(true);
    expect(isEncryptedReasoningItem({ type: 'message', encrypted_content: 'x' })).toBe(false);
    expect(isEncryptedReasoningItem({ type: 'reasoning' })).toBe(false);
    expect(isEncryptedReasoningItem(null)).toBe(false);
  });

  it('输入含密文项即判定为回放加密推理', () => {
    expect(inputReplaysEncryptedReasoning([{ role: 'user', content: [] }, blob('rs_1')])).toBe(true);
    expect(inputReplaysEncryptedReasoning([{ role: 'user', content: [] }])).toBe(false);
    expect(inputReplaysEncryptedReasoning(undefined)).toBe(false);
  });
});

describe('isRefusedEncryptedReasoningError', () => {
  it('识别结构化错误码', () => {
    expect(isRefusedEncryptedReasoningError({ code: 'invalid_encrypted_content' })).toBe(true);
    expect(isRefusedEncryptedReasoningError({ errorCode: 'invalid_encrypted_content' })).toBe(true);
  });

  it('识别换密钥/过期/无法校验三类文案', () => {
    expect(
      isRefusedEncryptedReasoningError({
        message: 'reasoning `encrypted_content` was not issued to this caller',
      }),
    ).toBe(true);
    expect(isRefusedEncryptedReasoningError('encrypted_content has expired')).toBe(true);
    expect(isRefusedEncryptedReasoningError('encrypted content could not be verified')).toBe(true);
  });

  it('普通错误不归类为密文拒绝', () => {
    expect(isRefusedEncryptedReasoningError({ message: 'rate limit' })).toBe(false);
    expect(isRefusedEncryptedReasoningError(new Error('boom'))).toBe(false);
    expect(isRefusedEncryptedReasoningError(undefined)).toBe(false);
  });
});

describe('resolveEncryptedReasoningRetryDecision', () => {
  const refused = { message: 'encrypted_content was not issued to this caller' };
  const history = [blob('rs_1'), blob('rs_2')];

  it('拒绝 + 回放密文时允许重试一次', () => {
    expect(
      resolveEncryptedReasoningRetryDecision({ error: refused, input: history }),
    ).toEqual({ retry: true, reason: 'refused' });
  });

  it('已取消 / 已重试 / 非拒绝 / 未回放均给出明确分类', () => {
    expect(
      resolveEncryptedReasoningRetryDecision({ error: refused, input: history, aborted: true }),
    ).toEqual({ retry: false, reason: 'aborted' });
    expect(
      resolveEncryptedReasoningRetryDecision({
        error: refused,
        input: history,
        alreadyRetried: true,
      }),
    ).toEqual({ retry: false, reason: 'already-retried' });
    expect(
      resolveEncryptedReasoningRetryDecision({ error: new Error('boom'), input: history }),
    ).toEqual({ retry: false, reason: 'not-refusal' });
    expect(
      resolveEncryptedReasoningRetryDecision({ error: refused, input: [{ role: 'user' }] }),
    ).toEqual({ retry: false, reason: 'no-encrypted-replay' });
  });
});

describe('stripEncryptedReasoningFromInput', () => {
  it('只剔除密文项，保留文本/工具调用/工具结果与顺序', () => {
    const input = [
      { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
      blob('rs_1'),
      { type: 'function_call', call_id: 'call_1', name: 'bash', arguments: '{}' },
      { type: 'function_call_output', call_id: 'call_1', output: 'ok' },
      { role: 'assistant', content: [{ type: 'output_text', text: 'done' }] },
    ];
    const result = stripEncryptedReasoningFromInput(input);
    expect(result.droppedCount).toBe(1);
    expect(result.input).toEqual([
      { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
      { type: 'function_call', call_id: 'call_1', name: 'bash', arguments: '{}' },
      { type: 'function_call_output', call_id: 'call_1', output: 'ok' },
      { role: 'assistant', content: [{ type: 'output_text', text: 'done' }] },
    ]);
  });

  it('非数组输入原样返回', () => {
    expect(stripEncryptedReasoningFromInput('x')).toEqual({ input: 'x', droppedCount: 0 });
  });
});

describe('createStaleEncryptedReasoningRegistry', () => {
  it('登记后命中并剔除，未登记密文不受影响', () => {
    const registry = createStaleEncryptedReasoningRegistry();
    const dead = [blob('rs_dead', 'dead-blob')];
    const fresh = [blob('rs_fresh', 'fresh-blob')];

    expect(registry.remember(dead)).toBe(1);
    expect(registry.isStale(dead[0])).toBe(true);
    expect(registry.isStale(fresh[0])).toBe(false);
    expect(registry.hasStale([...dead, ...fresh])).toBe(true);

    const stripped = registry.strip([...dead, ...fresh]);
    expect(stripped.droppedCount).toBe(1);
    expect(stripped.input).toEqual(fresh);
  });

  it('按 id + 密文区分，同 id 新密文不误杀', () => {
    const registry = createStaleEncryptedReasoningRegistry();
    registry.remember([blob('rs_1', 'old')]);
    expect(registry.isStale(blob('rs_1', 'new'))).toBe(false);
  });

  it('clear 清空登记', () => {
    const registry = createStaleEncryptedReasoningRegistry();
    registry.remember([blob('rs_1')]);
    registry.clear();
    expect(registry.hasStale([blob('rs_1')])).toBe(false);
  });
});
