/** AI SDK 适配器原始事件观察入口测试。 */
import type { StreamTextResult, ToolSet } from 'ai';
import { adaptChatStream, type ChatStreamRawPartObservation } from '../chatStreamAdapter';

/** 从固定事件序列构造适配器可消费的流结果。 */
function streamOf(parts: readonly Record<string, unknown>[]): StreamTextResult<ToolSet, never> {
  return {
    fullStream: (async function* () {
      yield* parts;
    })(),
  } as unknown as StreamTextResult<ToolSet, never>;
}

describe('adaptChatStream 原始事件观察', () => {
  it('在过滤和文本变换前观察事件，观察者异常不会破坏 UI 流', async () => {
    const observed: ChatStreamRawPartObservation[] = [];
    const parts = [
      { type: 'raw', rawValue: { sseKeepalive: true } },
      { type: 'text-delta', delta: 'secret-token' },
    ];
    const events = [];
    for await (const event of adaptChatStream(streamOf(parts), {
      transformDeltaText: () => '[已隐藏]',
      onRawPart: observation => {
        observed.push(observation);
        if (observed.length === 1) throw new Error('观察者故障');
      },
      idleTimeoutMs: 0,
      firstItemTimeoutMs: 0,
      terminalGraceMs: 0,
    }, { text: '' })) events.push(event);

    expect(observed.map(item => item.part)).toEqual(parts);
    expect(events).toContainEqual({ type: 'text-delta', content: '[已隐藏]' });
    expect(observed[1]?.part).toMatchObject({ delta: 'secret-token' });
  });

  it('取消分支之前仍观察真实源事件，并保持时间不倒退', async () => {
    const controller = new AbortController();
    controller.abort();
    const observed: ChatStreamRawPartObservation[] = [];
    const events = [];
    for await (const event of adaptChatStream(streamOf([
      { type: 'text-delta', delta: '不会被转发' },
    ]), {
      signal: controller.signal,
      onRawPart: observation => observed.push(observation),
      idleTimeoutMs: 0,
      firstItemTimeoutMs: 0,
      terminalGraceMs: 0,
    }, { text: '' })) events.push(event);

    expect(observed).toHaveLength(1);
    expect(observed[0]?.part).toMatchObject({ type: 'text-delta', delta: '不会被转发' });
    expect(events).toContainEqual({ type: 'error', message: '请求已取消', code: 'ABORTED' });
  });
});
