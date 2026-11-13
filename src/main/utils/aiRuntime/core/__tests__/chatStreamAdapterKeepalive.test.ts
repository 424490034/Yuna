/**
 * @jest-environment node
 */
// info 流适配器心跳续期与 in-band 错误帧透传测试：
// info 心跳帧（保活 raw part）预算内续期空闲看门狗、不满足首事件、超预算仍停滞中止；
// info 非 AiRuntimeError 的 HTTP 状态码随 error 事件透传供下游既有分类判定可重试性
import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../../agents/edge/types';
import { AiRuntimeError } from '../types';
import { adaptChatStream as adapt } from '../chatStreamAdapter';
import { rebuildErrorFromStreamEvent } from '../inBandStreamErrorCore';
import { decideTransportRetry } from '../llmErrorClassifyCore';

// info 可中止 sleep（真实定时器，短窗口 + 充裕裕量防抖）
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 带延时步骤（part + 产出前等待） */
interface StreamStep {
  part: Record<string, unknown>;
  delayMs: number;
}

// info 构造带延时的最小流式结果替身（适配器只消费 fullStream）
const streamOfSteps = (
  steps: StreamStep[],
): StreamTextResult<ToolSet, never> =>
  ({
    fullStream: (async function* () {
      for (const step of steps) {
        await delay(step.delayMs);
        yield step.part;
      }
    })(),
  }) as unknown as StreamTextResult<ToolSet, never>;

// info 收集适配器事件
const collect = async (
  steps: StreamStep[],
  options: Parameters<typeof adapt>[1],
): Promise<EdgeChatSseEvent[]> => {
  const events: EdgeChatSseEvent[] = [];
  for await (const event of adapt(streamOfSteps(steps), options, { text: '' })) {
    events.push(event);
  }
  return events;
};

// info SSE 注释帧保活 part（native 解析器对 comment 帧的产出形态）
const keepalive = (): Record<string, unknown> => ({
  type: 'raw',
  rawValue: { sseKeepalive: true },
});

// info 普通 provider 原始 chunk（未确认保活语义）
const rawChunk = (): Record<string, unknown> => ({
  type: 'raw',
  rawValue: { id: 'c1', choices: [] },
});

describe('adaptChatStream（心跳续期）', () => {
  it('真实产出后心跳帧续期空闲截止：间歇心跳不被误杀', async () => {
    // info 空闲超时 120ms，心跳每 40ms 一次共 7 次（跨度 280ms > 120ms）：
    // info 若心跳不续期，首个 120ms 静默窗口即停滞中止
    const steps: StreamStep[] = [
      { part: { type: 'text-delta', delta: 'a' }, delayMs: 0 },
    ];
    for (let i = 0; i < 7; i += 1) {
      steps.push({ part: keepalive(), delayMs: 40 });
    }
    const events = await collect(steps, { idleTimeoutMs: 120, terminalGraceMs: 0 });
    expect(events.map((event) => event.type)).toEqual(['text-delta']);
  });

  it('心跳超预算（空闲超时 × 3）后停滞兜底恢复生效', async () => {
    // info 空闲超时 60ms → 预算 180ms；心跳每 30ms 持续 360ms，预算耗尽必须中止
    const steps: StreamStep[] = [{ part: { type: 'text-delta', delta: 'a' }, delayMs: 0 }];
    for (let i = 0; i < 12; i += 1) {
      steps.push({ part: keepalive(), delayMs: 30 });
    }
    const events = await collect(steps, { idleTimeoutMs: 60, terminalGraceMs: 0 });
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_IDLE_TIMEOUT', retryable: true });
  });

  it('心跳不满足首事件看门狗：首个真实产出前的纯心跳静默仍按首事件超时中止', async () => {
    // info 首事件 50ms；心跳每 10ms 一次共 25 次；真实产出最后才到 → 50ms 即首字节停滞
    const steps: StreamStep[] = [];
    for (let i = 0; i < 25; i += 1) {
      steps.push({ part: keepalive(), delayMs: 10 });
    }
    steps.push({ part: { type: 'text-delta', delta: 'late' }, delayMs: 10 });
    const events = await collect(steps, {
      idleTimeoutMs: 500,
      firstItemTimeoutMs: 50,
      terminalGraceMs: 0,
    });
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_IDLE_TIMEOUT' });
    expect(error?.message).toContain('首字节');
  });

  it('预算内心跳触发 onKeepalive 回调，真实产出不触发', async () => {
    const onKeepalive = jest.fn();
    const steps: StreamStep[] = [
      { part: { type: 'text-delta', delta: 'a' }, delayMs: 0 },
      { part: keepalive(), delayMs: 10 },
      { part: keepalive(), delayMs: 10 },
    ];
    const events = await collect(steps, {
      idleTimeoutMs: 200,
      terminalGraceMs: 0,
      onKeepalive,
    });
    expect(events).toHaveLength(1);
    expect(onKeepalive).toHaveBeenCalledTimes(2);
  });

  it('未确认保活语义的原始 chunk 不算进度：纯 raw 静默仍停滞中止', async () => {
    const steps: StreamStep[] = [
      { part: rawChunk(), delayMs: 0 },
      { part: { type: 'text-delta', delta: 'late' }, delayMs: 300 },
    ];
    // info raw chunk 不算进度：不翻转首事件等待；显式首事件预算 80ms 到点即停滞中止
    const events = await collect(steps, {
      idleTimeoutMs: 80,
      firstItemTimeoutMs: 80,
      terminalGraceMs: 0,
    });
    const error = events.find((event) => event.type === 'error');
    expect(error).toMatchObject({ type: 'error', code: 'STREAM_IDLE_TIMEOUT' });
  });
});

describe('adaptChatStream（in-band 错误帧透传）', () => {
  it('普通 Error 携带的 HTTP 状态码随 error 事件透传', async () => {
    // info SSE in-band 错误帧解析出的普通 Error 携带 statusCode，
    // info 下游既有分类（describeStreamError）据此判定可重试性
    const plainError = new Error('model busy');
    (plainError as unknown as Record<string, unknown>).statusCode = 429;
    const events = await collect(
      [{ part: { type: 'error', error: plainError }, delayMs: 0 }],
      { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0 },
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'PROVIDER_ERROR',
      message: 'model busy',
      statusCode: 429,
    });
  });

  it('AiRuntimeError 结构化字段透传行为保持不变', async () => {
    const classified = new AiRuntimeError('AIRUNTIME_SERVER_ERROR', '服务不可用', undefined, true, 503);
    const events = await collect(
      [{ part: { type: 'error', error: classified }, delayMs: 0 }],
      { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0 },
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'AIRUNTIME_SERVER_ERROR',
      statusCode: 503,
      retryable: true,
    });
  });

  it('流内错误帧的结构化字段随事件透传（errorCode / errorStatus / rpcDetails / headers）', async () => {
    const plainError = new Error('quota exceeded');
    Object.assign(plainError, {
      statusCode: 429,
      errorCode: 'insufficient_quota',
      errorStatus: 'RESOURCE_EXHAUSTED',
      rpcDetails: [
        { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'QUOTA_EXHAUSTED' },
      ],
      headers: new Headers({ 'x-should-retry': 'true' }),
    });
    const events = await collect(
      [{ part: { type: 'error', error: plainError }, delayMs: 0 }],
      { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0 },
    );
    const errorEvent = events[0] as Extract<EdgeChatSseEvent, { type: 'error' }>;
    expect(errorEvent).toMatchObject({
      type: 'error',
      code: 'PROVIDER_ERROR',
      errorCode: 'insufficient_quota',
      errorStatus: 'RESOURCE_EXHAUSTED',
    });
    expect(errorEvent.rpcDetails).toHaveLength(1);
    expect(errorEvent.headers?.get('x-should-retry')).toBe('true');
    // info 重建后的错误进入统一裁决：RPC details 判额度墙，x-should-retry true 不得覆盖
    expect(decideTransportRetry(rebuildErrorFromStreamEvent(errorEvent), 0)).toMatchObject({
      retryable: false,
      reason: 'QUOTA_EXHAUSTED',
    });
  });

  it('流内错误帧的 x-should-retry false 参与统一重试裁决', async () => {
    const plainError = new Error('upstream down');
    Object.assign(plainError, {
      statusCode: 503,
      headers: new Headers({ 'x-should-retry': 'false' }),
    });
    const events = await collect(
      [{ part: { type: 'error', error: plainError }, delayMs: 0 }],
      { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0 },
    );
    const errorEvent = events[0] as Extract<EdgeChatSseEvent, { type: 'error' }>;
    expect(decideTransportRetry(rebuildErrorFromStreamEvent(errorEvent), 0)).toMatchObject({
      retryable: false,
    });
  });
});
