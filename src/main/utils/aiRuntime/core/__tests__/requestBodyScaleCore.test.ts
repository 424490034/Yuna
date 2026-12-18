/**
 * @jest-environment node
 */
/**
 * requestBodyScaleCore 单测：请求体规模计数口径（只统计数量与字节，不输出正文）。
 */
import { summarizeRequestBodyScale } from '../requestBodyScaleCore';

describe('summarizeRequestBodyScale', () => {
  it('统计序列化字节、消息数、图片数与工具数', () => {
    const imageA = 'A'.repeat(120);
    const imageB = 'B'.repeat(80);
    const body = {
      model: 'deepseek-v4.1-flash',
      tools: [{ type: 'function' }, { type: 'function' }],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: '看图' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${imageA}` } },
          ],
        },
        {
          role: 'tool',
          content: [
            { type: 'image', image: `data:image/webp;base64,${imageB}` },
          ],
        },
        { role: 'assistant', content: '完成' },
      ],
    };
    const summary = summarizeRequestBodyScale(body);
    expect(summary.messageCount).toBe(3);
    expect(summary.toolCount).toBe(2);
    expect(summary.imageCount).toBe(2);
    expect(summary.imageBase64Bytes).toBe(200);
    expect(summary.totalBytes).toBe(Buffer.byteLength(JSON.stringify(body), 'utf8'));
  });

  it('支持 Anthropic 风格 source.data 统计且复用已序列化字符串', () => {
    const body = {
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/jpeg', data: 'C'.repeat(64) },
            },
          ],
        },
      ],
    };
    const serialized = JSON.stringify(body);
    const summary = summarizeRequestBodyScale(body, serialized);
    expect(summary.imageCount).toBe(1);
    expect(summary.imageBase64Bytes).toBe(64);
    expect(summary.totalBytes).toBe(Buffer.byteLength(serialized, 'utf8'));
    expect(summary.toolCount).toBe(0);
  });

  it('空请求体与非法输入返回零值计数', () => {
    const summary = summarizeRequestBodyScale(undefined);
    expect(summary).toEqual({
      totalBytes: Buffer.byteLength('null', 'utf8'),
      messageCount: 0,
      imageCount: 0,
      imageBase64Bytes: 0,
      toolCount: 0,
    });
  });
});
