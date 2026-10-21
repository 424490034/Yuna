/**
 * assistantPayloadSpillCore 测试 — 落库 assistant 载荷内工具结果截断。
 */
import { truncateAssistantPayloadToolResults } from '../assistantPayloadSpillCore';

describe('assistantPayloadSpillCore 载荷内工具结果截断', () => {
  it('非 JSON 载荷原样返回', () => {
    const raw = 'plain text';
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.payload).toBe(raw);
    expect(result.truncated).toBe(0);
  });

  it('无 parts 的 JSON 载荷原样返回', () => {
    const raw = JSON.stringify({ v: 1 });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(0);
  });

  it('短工具结果不截断', () => {
    const raw = JSON.stringify({
      parts: [{ type: 'tool', name: 'read_file', result: 'short' }],
    });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(0);
    expect(result.payload).toBe(raw);
  });

  it('超阈值工具结果被截断', () => {
    const raw = JSON.stringify({
      parts: [{ type: 'tool', name: 'read_file', result: 'x'.repeat(60_000) }],
    });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(1);
    expect(result.payload.length).toBeLessThan(raw.length);
  });

  it('截断后保留结果头部', () => {
    const raw = JSON.stringify({
      parts: [{ type: 'tool', name: 'read_file', result: `HEAD${'y'.repeat(60_000)}` }],
    });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.payload).toContain('HEAD');
  });

  it('多个超阈值工具结果全部截断并计数', () => {
    const raw = JSON.stringify({
      parts: [
        { type: 'tool', name: 'read_file', result: 'a'.repeat(60_000) },
        { type: 'text', text: 'plain' },
        { type: 'tool', name: 'grep', result: 'b'.repeat(30_000) },
      ],
    });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(2);
  });

  it('文本 part 不受影响', () => {
    const raw = JSON.stringify({
      parts: [{ type: 'text', text: 'z'.repeat(60_000) }],
    });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(0);
    expect(result.payload).toBe(raw);
  });

  it('载荷 JSON 结构损坏时原样返回', () => {
    const raw = '{"parts": [';
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.payload).toBe(raw);
    expect(result.truncated).toBe(0);
  });

  it('缺省工具名按通用阈值判定', () => {
    const raw = JSON.stringify({ parts: [{ type: 'tool', result: 'q'.repeat(60_000) }] });
    const result = truncateAssistantPayloadToolResults(raw);
    expect(result.truncated).toBe(1);
  });
});
