/**
 * assistantPayloadSpillCore 测试 — 落库 assistant 载荷内工具结果截断。
 */
import {
  truncateAssistantPayloadParts,
  truncateAssistantPayloadToolResults,
} from '../assistantPayloadSpillCore';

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

  it('提供外置回调时多模态图片 base64 被替换为引用', () => {
    const parts = [
      {
        type: 'tool' as const,
        name: 'view_image',
        result: 'ok',
        resultStructured: [
          { type: 'image', source: { media_type: 'image/png', data: 'AAAA' } },
        ],
      },
    ];
    const spilled = truncateAssistantPayloadParts(parts, {
      spillImage: () => ({ ref: '[图片已外置: x.png]', bytes: 3 }),
    });
    const structured = spilled.parts[0].resultStructured as Array<{
      source: { data: string };
    }>;
    expect(structured[0].source.data).toBe('[图片已外置: x.png]');
  });

  it('外置回调返回 null 时图片保持原样', () => {
    const parts = [
      {
        type: 'tool' as const,
        name: 'view_image',
        result: 'ok',
        resultStructured: [
          { type: 'image', source: { media_type: 'image/png', data: 'AAAA' } },
        ],
      },
    ];
    const spilled = truncateAssistantPayloadParts(parts, { spillImage: () => null });
    const structured = spilled.parts[0].resultStructured as Array<{
      source: { data: string };
    }>;
    expect(structured[0].source.data).toBe('AAAA');
  });

  it('无外置回调时多模态结果不被改动', () => {
    const parts = [
      {
        type: 'tool' as const,
        name: 'view_image',
        result: 'ok',
        resultStructured: [
          { type: 'image', source: { media_type: 'image/png', data: 'AAAA' } },
        ],
      },
    ];
    const spilled = truncateAssistantPayloadParts(parts);
    expect(spilled.parts[0].resultStructured).toBe(parts[0].resultStructured);
  });
});
