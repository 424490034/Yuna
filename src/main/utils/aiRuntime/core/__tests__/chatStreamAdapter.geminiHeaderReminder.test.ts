/**
 * @jest-environment node
 */
// info 流适配器 Gemini 标题 runaway：阈值处按开关产出提醒事件或回落既有思考环错误
import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../../agents/edge/types';
import { adaptChatStream } from '../chatStreamAdapter';

// info 构造仅含 fullStream 的最小流结果（适配器仅消费该字段）
const streamOf = (parts: Record<string, unknown>[]): StreamTextResult<ToolSet, never> =>
  ({
    fullStream: (async function* () {
      for (const part of parts) yield part;
    })(),
  }) as unknown as StreamTextResult<ToolSet, never>;

// info 收集适配器事件（关闭超时以聚焦护栏语义）
const collect = async (
  parts: Record<string, unknown>[],
  options: { loopGuardLevel?: 'semantic' | 'exact' | 'off'; geminiHeaderRunReminder?: boolean } = {},
): Promise<EdgeChatSseEvent[]> => {
  const events: EdgeChatSseEvent[] = [];
  for await (const event of adaptChatStream(
    streamOf(parts),
    { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0, ...options },
    { text: '' },
  )) {
    events.push(event);
  }
  return events;
};

// info 生成 n 条互不相同的 Markdown 缩略标题（单换行分隔，绕开近重复段落检测）
const headerRunDelta = (count: number): string =>
  Array.from(
    { length: count },
    (_unused, index) => `## Plan step ${index} alpha${index} unique${index}`,
  ).join('\n') + '\n';

// info 纯思考通道 part 构造
const reasoningParts = (delta: string): Record<string, unknown>[] => [
  { type: 'reasoning-start', id: 'r1' },
  { type: 'reasoning-delta', id: 'r1', delta },
  { type: 'reasoning-end', id: 'r1' },
  { type: 'finish' },
];

describe('adaptChatStream Gemini 标题 runaway 提醒', () => {
  it('36 个标题 + 提醒开关：产出一条 thinking-reminder（count=36）且无 error', async () => {
    const events = await collect(reasoningParts(headerRunDelta(36)), {
      loopGuardLevel: 'semantic',
      geminiHeaderRunReminder: true,
    });
    const reminders = events.filter((event) => event.type === 'thinking-reminder');
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      type: 'thinking-reminder',
      reason: 'gemini-header-run',
      count: 36,
    });
    expect(events.some((event) => event.type === 'error')).toBe(false);
  });

  it('36 个标题 + 未开提醒：回落既有 STREAM_THINKING_LOOP 错误', async () => {
    const events = await collect(reasoningParts(headerRunDelta(36)), {
      loopGuardLevel: 'semantic',
    });
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_THINKING_LOOP', retryable: true });
    expect(events.some((event) => event.type === 'thinking-reminder')).toBe(false);
  });

  it('35 个标题：未达阈值不触发提醒也不报错', async () => {
    const events = await collect(reasoningParts(headerRunDelta(35)), {
      loopGuardLevel: 'semantic',
      geminiHeaderRunReminder: true,
    });
    expect(events.some((event) => event.type === 'thinking-reminder')).toBe(false);
    expect(events.some((event) => event.type === 'error')).toBe(false);
  });

  it('阈值前发生工具调用：重置计数后续不再触发', async () => {
    const parts = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-delta', id: 'r1', delta: headerRunDelta(30) },
      { type: 'tool-input-start', toolName: 'read', toolCallId: 't1' },
      { type: 'tool-call', toolName: 'read', toolCallId: 't1', input: {} },
      { type: 'reasoning-start', id: 'r2' },
      { type: 'reasoning-delta', id: 'r2', delta: headerRunDelta(20) },
      { type: 'reasoning-end', id: 'r2' },
      { type: 'finish' },
    ];
    const events = await collect(parts, {
      loopGuardLevel: 'semantic',
      geminiHeaderRunReminder: true,
    });
    expect(events.some((event) => event.type === 'thinking-reminder')).toBe(false);
    expect(events.some((event) => event.type === 'error')).toBe(false);
  });
});
