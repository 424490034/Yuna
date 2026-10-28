/**
 * @jest-environment node
 */
// info 流适配器首事件预算缺省语义测试：空流按首事件预算判决（不等到空闲超时）
import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../../agents/edge/types';
import { adaptChatStream as adapt } from '../chatStreamAdapter';

// info 构造永不产出的静默流式结果替身（模拟零字节黑洞网关）
const silentStream = (): StreamTextResult<ToolSet, never> =>
  ({
    fullStream: (async function* () {
      // info 永久挂起不产出（黑洞网关语义）；yield* 空序列绕过生成器空产出检查
      yield* ([] as never[]) as unknown as AsyncGenerator<never>;
      await new Promise<void>(() => {});
    })(),
  }) as unknown as StreamTextResult<ToolSet, never>;

// info 启动适配器（分离 run promise 与事件收集，供假定时器分阶段推进断言）
const start = (
  options: Parameters<typeof adapt>[1],
): { events: EdgeChatSseEvent[]; run: Promise<void> } => {
  const events: EdgeChatSseEvent[] = [];
  const run = (async () => {
    for await (const event of adapt(silentStream(), options, { text: '' })) {
      events.push(event);
    }
  })();
  return { events, run };
};

describe('adaptChatStream（首事件缺省预算）', () => {
  it('缺省首事件预算 300s 下限：空流不按空闲缺省（120s）判决', async () => {
    jest.useFakeTimers();
    try {
      const { events, run } = start({});
      // info 空闲缺省 120s 已过：空流尚未判决（首事件预算 300s 接管）
      await jest.advanceTimersByTimeAsync(130_000);
      expect(events).toEqual([]);
      // info 首事件预算 300s 到点：空流判决为可重试超时错误
      await jest.advanceTimersByTimeAsync(170_000);
      await expect(run).resolves.toBeUndefined();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'error',
        code: 'STREAM_IDLE_TIMEOUT',
        retryable: true,
      });
      expect(
        (events[0] as Extract<EdgeChatSseEvent, { type: 'error' }>).message,
      ).toContain('首字节');
    } finally {
      jest.useRealTimers();
    }
  });
});
