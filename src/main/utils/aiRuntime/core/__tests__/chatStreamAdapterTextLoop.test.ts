/**
 * @jest-environment node
 */
// info 正文 text-delta 死循环检测接线测试：标点环/近重复段经 STREAM_THINKING_LOOP 既有链路停流；
// info 正常省略号/分隔线/表格/缩进代码/数字串不误杀；工具调用后正文检测解除；收尾扫描不漏尾段
import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../../agents/edge/types';
import { adaptChatStream as adapt } from '../chatStreamAdapter';

// info 构造最小流式结果替身（适配器只消费 fullStream）
const streamOf = (parts: Record<string, unknown>[]): StreamTextResult<ToolSet, never> =>
  ({
    fullStream: (async function* () {
      for (const part of parts) yield part;
    })(),
  }) as unknown as StreamTextResult<ToolSet, never>;

// info 收集适配器事件（看门狗全关，聚焦检测语义）
const collect = async (parts: Record<string, unknown>[]): Promise<EdgeChatSseEvent[]> => {
  const events: EdgeChatSseEvent[] = [];
  for await (const event of adapt(
    streamOf(parts),
    { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0 },
    { text: '' },
  )) {
    events.push(event);
  }
  return events;
};

// info 正文文本增量 part
const textDelta = (delta: string): Record<string, unknown> => ({ type: 'text-delta', delta });

// info 近重复段落样本（与思考通道测试同口径，≥60 归一化字符）
const LOOP_PARAGRAPH =
  'the quick brown fox jumps over the lazy dog while thinking about the next step carefully now';

describe('adaptChatStream（正文死循环检测）', () => {
  it('正文标点死循环命中：产出可重试 STREAM_THINKING_LOOP 并停流', async () => {
    const events = await collect([textDelta('好的。'), textDelta('。'.repeat(1024))]);
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_THINKING_LOOP', retryable: true });
    // info 命中增量不再转发：仅首个正常增量到达
    expect(events.filter((event) => event.type === 'text-delta')).toHaveLength(1);
  });

  it('正文近重复段落死循环命中', async () => {
    const parts = Array.from({ length: 10 }, () => textDelta(`${LOOP_PARAGRAPH}\n\n`));
    const events = await collect(parts);
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_THINKING_LOOP', retryable: true });
  });

  it('正文收尾扫描：尾段补全重复簇时命中', async () => {
    const parts = Array.from({ length: 7 }, () => textDelta(`${LOOP_PARAGRAPH}\n\n`));
    // info 第 8 段无空行结尾，留在待切分缓冲，由流结束后的收尾扫描补判
    parts.push(textDelta(LOOP_PARAGRAPH));
    const events = await collect(parts);
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_THINKING_LOOP', retryable: true });
    expect(events.filter((event) => event.type === 'text-delta')).toHaveLength(8);
  });

  it('正常省略号/分隔线/表格/缩进代码/数字串不误杀', async () => {
    const parts = [
      textDelta('先看结果……\n\n'),
      textDelta('---\n\n'),
      textDelta('| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n\n'),
      textDelta('    const value = compute(input);\n    return value;\n\n'),
      textDelta(`${'1'.repeat(200)}\n\n`),
      textDelta('done.'),
      { type: 'finish' },
    ];
    const events = await collect(parts);
    expect(events.find((event) => event.type === 'error')).toBeUndefined();
    expect(events.filter((event) => event.type === 'text-delta')).toHaveLength(6);
  });

  it('工具调用开始后正文检测解除：后续标点串不拦截', async () => {
    const events = await collect([
      { type: 'tool-input-start', toolName: 'read', toolCallId: 't1' },
      { type: 'tool-input-delta', toolName: 'read', toolCallId: 't1', delta: '{}' },
      textDelta('。'.repeat(1024)),
    ]);
    expect(events.find((event) => event.type === 'error')).toBeUndefined();
    expect(events.filter((event) => event.type === 'text-delta')).toHaveLength(1);
  });
});
