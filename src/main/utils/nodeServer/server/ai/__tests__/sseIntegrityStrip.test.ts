/**
 * @jest-environment node
 */
/**
 * 出口思考完整性字段剥离测试 — SSE/中继出口不外带 signature/redactedData
 */
import {
  stripThinkIntegrityFields,
  stripSdkReasoningIntegrity,
} from '../shared/sseIntegrityStrip';
import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';

describe('stripThinkIntegrityFields', () => {
  it('think 携带签名 → 剥离为仅含 content 的最小事件', () => {
    const event: EdgeChatSseEvent = {
      type: 'think',
      content: '思考内容',
      signature: 'sig_secret',
    };
    expect(stripThinkIntegrityFields(event)).toEqual({
      type: 'think',
      content: '思考内容',
    });
  });

  it('think 携带脱敏密文 → 同样剥离', () => {
    const event: EdgeChatSseEvent = {
      type: 'think',
      content: '',
      redactedData: 'encrypted_blob',
    };
    expect(stripThinkIntegrityFields(event)).toEqual({
      type: 'think',
      content: '',
    });
  });

  it('think 无完整性字段 → 原样返回（零拷贝）', () => {
    const event: EdgeChatSseEvent = { type: 'think', content: '纯思考' };
    expect(stripThinkIntegrityFields(event)).toBe(event);
  });

  it('非 think 事件 → 原样返回', () => {
    const event: EdgeChatSseEvent = { type: 'text-delta', content: '正文' };
    expect(stripThinkIntegrityFields(event)).toBe(event);
  });
});

describe('stripSdkReasoningIntegrity', () => {
  it('分片携带 anthropic.signature → 元数据被移除', () => {
    const part = {
      type: 'reasoning-delta',
      delta: '',
      providerMetadata: { anthropic: { signature: 'sig_x' }, other: { a: 1 } },
    };
    expect(stripSdkReasoningIntegrity(part)).toEqual({
      type: 'reasoning-delta',
      delta: '',
      providerMetadata: { anthropic: {}, other: { a: 1 } },
    });
  });

  it('分片携带 redactedData → 移除密文但保留同级字段', () => {
    const part = {
      type: 'reasoning-start',
      providerMetadata: { anthropic: { redactedData: 'blob', note: 'keep' } },
    };
    expect(stripSdkReasoningIntegrity(part)).toEqual({
      type: 'reasoning-start',
      providerMetadata: { anthropic: { note: 'keep' } },
    });
  });

  it('无完整性字段 → 原样返回（零拷贝）', () => {
    const part = { type: 'text-delta', delta: '正文' };
    expect(stripSdkReasoningIntegrity(part)).toBe(part);
  });

  it('非对象值 → 原样返回', () => {
    expect(stripSdkReasoningIntegrity('raw')).toBe('raw');
    expect(stripSdkReasoningIntegrity(null)).toBeNull();
  });
});
