/**
 * 会话 HTML 流式写出单测
 *
 * @jest-environment node
 */

import { buildSessionHtml } from '../htmlBuildCore';
import { writeSessionHtmlStream, type HtmlChunkSink } from '../htmlStreamCore';

/** 内存写出目标 */
class MemorySink implements HtmlChunkSink {
  /** 已写出的分块 */
  readonly chunks: string[] = [];

  /** 记录分块 */
  write(chunk: string): void {
    this.chunks.push(chunk);
  }
}

/** 基础消息 */
const messages = [
  { role: 'user', content: '流式提问' },
  { role: 'assistant', content: '流式回答' },
];

describe('writeSessionHtmlStream', () => {
  it('按分块写出，结果与字符串构建一致', async () => {
    const sink = new MemorySink();
    const result = await writeSessionHtmlStream({ messages, title: '流式导出', sink });

    expect(sink.chunks.length).toBeGreaterThan(3);
    expect(sink.chunks.join('')).toBe(buildSessionHtml(messages, '流式导出'));
    expect(result.bytes).toBe(Buffer.byteLength(sink.chunks.join(''), 'utf8'));
  });

  it('上限可配置且输出不超过上限', async () => {
    const sink = new MemorySink();
    const large = Array.from({ length: 50 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: 'B'.repeat(5_000),
    }));
    const result = await writeSessionHtmlStream({
      messages: large,
      title: '小上限',
      sink,
      maxBytes: 8 * 1024,
    });
    const output = sink.chunks.join('');

    expect(result.bytes).toBeLessThanOrEqual(8 * 1024);
    expect(output).toContain('已达体积上限 8192 字节');
    expect(result.omitted).toBeGreaterThan(0);
  });
});
