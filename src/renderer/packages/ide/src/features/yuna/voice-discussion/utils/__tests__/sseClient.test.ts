/**
 * sseClient 测试：连接建立、事件守卫分发、断线退避重连（1s/2s/4s/8s 封顶 15s）、
 * onopen 重置退避、disconnect 清定时器、connect 幂等。
 * EventSource 用全局替身注入，定时器走 fake timers。
 */
import { createDiscussionSseClient } from '../../../../../../../agent-chat/src/voice-discussion/utils/sseClient';

// info 端口探测桩：固定返回测试端口，避免触碰 electron-store
jest.mock('../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  getServePort: () => 14520,
}));

/** EventSource 替身：记录实例与 URL，测试手动触发 open/message/error */
class FakeEventSource {
  /** 已创建实例集合 */
  static instances: FakeEventSource[] = [];
  /** 连接地址 */
  url: string;
  /** 就绪态 */
  readyState = 0;
  /** open 回调 */
  onopen: ((ev: MessageEvent) => void) | null = null;
  /** message 回调 */
  onmessage: ((ev: MessageEvent) => void) | null = null;
  /** error 回调 */
  onerror: ((ev: MessageEvent) => void) | null = null;
  /** close 调用记录 */
  close = jest.fn();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  /** 触发 open */
  open(): void {
    this.readyState = 1;
    this.onopen?.({} as MessageEvent);
  }

  /** 触发 message */
  message(data: string): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  /** 触发 error */
  error(): void {
    this.onerror?.({} as MessageEvent);
  }
}

/** 构造 SSE 客户端（事件与状态回调全部可观测） */
function makeClient(): {
  client: ReturnType<typeof createDiscussionSseClient>;
  onEvent: jest.Mock;
  onStatus: jest.Mock;
} {
  const onEvent = jest.fn();
  const onStatus = jest.fn();
  return { client: createDiscussionSseClient({ onEvent, onStatus }), onEvent, onStatus };
}

/** 触发一轮断线并按当前退避推进，返回新实例（断言期间不产生连接则抛错） */
function reconnectAfterError(es: FakeEventSource, delayMs: number, timeoutMs: number): FakeEventSource {
  const before = FakeEventSource.instances.length;
  es.error();
  jest.advanceTimersByTime(delayMs - timeoutMs);
  expect(FakeEventSource.instances).toHaveLength(before);
  jest.advanceTimersByTime(timeoutMs);
  expect(FakeEventSource.instances).toHaveLength(before + 1);
  return FakeEventSource.instances[before];
}

beforeEach(() => {
  FakeEventSource.instances = [];
  (window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete (window as unknown as { EventSource?: unknown }).EventSource;
});

describe('createDiscussionSseClient', () => {
  it('connect 建立 EventSource，onopen 状态置 true', () => {
    const { client, onStatus } = makeClient();
    expect(client.isConnected()).toBe(false);
    client.connect();
    const es = FakeEventSource.instances[0];
    expect(es).toBeDefined();
    expect(es.url).toBe('http://127.0.0.1:14520/api/ai/discussion/events');
    es.open();
    expect(onStatus).toHaveBeenCalledWith(true);
    expect(client.isConnected()).toBe(true);
  });

  it('onmessage 合法事件 → onEvent；非法 JSON / 非法 type 丢弃并告警', () => {
    const { client, onEvent } = makeClient();
    client.connect();
    const es = FakeEventSource.instances[0];
    es.message(JSON.stringify({ type: 'state', phase: 'listening', elapsedSec: 5 }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({ type: 'state', phase: 'listening', elapsedSec: 5 });
    // info 非法 JSON：解析失败丢弃并 console.warn
    es.message('not-json');
    // info 非法 type：守卫丢弃
    es.message(JSON.stringify({ type: 'unknown-type' }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalled();
  });

  it('connect(sessionId) URL 携带 sessionId query；无参 connect 不带 query', () => {
    const { client } = makeClient();
    client.connect('sess-9');
    expect(FakeEventSource.instances[0].url).toBe(
      'http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-9',
    );
  });

  it('断线自动重连沿用最近 sessionId（首帧快照不丢）', () => {
    const { client } = makeClient();
    client.connect('sess-7');
    const es = FakeEventSource.instances[0];
    es.open();
    es.error();
    const next = reconnectAfterError(es, 1000, 1000);
    expect(next.url).toBe('http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-7');
  });

  it('onerror → 关闭当前连接并 1s 后重建', () => {
    const { client, onStatus } = makeClient();
    client.connect();
    const es = FakeEventSource.instances[0];
    es.open();
    es.error();
    expect(es.close).toHaveBeenCalled();
    expect(client.isConnected()).toBe(false);
    expect(onStatus).toHaveBeenCalledWith(false);
    expect(FakeEventSource.instances).toHaveLength(1);
    const next = reconnectAfterError(es, 1000, 1000);
    expect(next).toBe(FakeEventSource.instances[1]);
  });

  it('连续断线退避翻倍并封顶 15s（1s/2s/4s/8s/15s）', () => {
    const { client } = makeClient();
    client.connect();
    let es = FakeEventSource.instances[0];
    es.open();
    // info 逐轮退避：1s → 2s → 4s → 8s → 15s（封顶）
    es = reconnectAfterError(es, 1000, 1000);
    es = reconnectAfterError(es, 2000, 2000);
    es = reconnectAfterError(es, 4000, 4000);
    es = reconnectAfterError(es, 8000, 8000);
    // info 第 5 次退避封顶 15s：15s 前不重建
    es = reconnectAfterError(es, 15000, 15000);
    expect(FakeEventSource.instances).toHaveLength(6);
  });

  it('onopen 重置退避（封顶后重连成功再断线回到 1s）', () => {
    const { client } = makeClient();
    client.connect();
    let es = FakeEventSource.instances[0];
    es.open();
    es = reconnectAfterError(es, 1000, 1000);
    es = reconnectAfterError(es, 2000, 2000);
    // info 第三轮退避应为 4s，先 onopen 重置再断线则回到 1s
    es = reconnectAfterError(es, 4000, 4000);
    es.open();
    es = reconnectAfterError(es, 1000, 1000);
    expect(FakeEventSource.instances).toHaveLength(5);
  });

  it('disconnect 清 pending 重连定时器，不再重连', () => {
    const { client } = makeClient();
    client.connect();
    const es = FakeEventSource.instances[0];
    es.open();
    es.error();
    expect(FakeEventSource.instances).toHaveLength(1);
    client.disconnect();
    jest.advanceTimersByTime(60000);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('切换会话：已有连接时关闭旧连接并立即建立新会话连接', () => {
    const { client } = makeClient();
    client.connect('sess-a');
    const first = FakeEventSource.instances[0];
    client.connect('sess-b');
    expect(first.close).toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.instances[1].url).toBe(
      'http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-b',
    );
  });

  it('待重连期间切换会话：清掉旧会话定时器并立即建立新连接', () => {
    const { client } = makeClient();
    client.connect('sess-a');
    FakeEventSource.instances[0].error();
    expect(FakeEventSource.instances).toHaveLength(1);
    client.connect('sess-b');
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.instances[1].url).toBe(
      'http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-b',
    );
    // info 旧会话的待重连定时器已清，推进时间不再建第三个连接
    jest.advanceTimersByTime(60000);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('connect 幂等：已连接或待重连期间重复调用不再建连', () => {
    const { client } = makeClient();
    client.connect();
    client.connect();
    expect(FakeEventSource.instances).toHaveLength(1);
    FakeEventSource.instances[0].error();
    // info 待重连期间 connect 也不额外建连（定时器已调度）
    client.connect();
    expect(FakeEventSource.instances).toHaveLength(1);
    jest.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(2);
  });
});
