// info AiTurnTrace 单元测试
// info 覆盖 startAiTurnTrace/startAiChildTurnSpan/deriveRootSpanId 与句柄 API
// info 通过自定义 tracer 收集 span 操作,验证属性/事件/状态/上下文派生

// info mock logger,避免 Electron 依赖链
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock observabilitySinks,捕获 registerTraceMeta/writeSpanEntity 调用
jest.mock('../../sinks/ObservabilitySinkRegistry', () => ({
  observabilitySinks: {
    registerTraceMeta: jest.fn(),
    writeSpanEntity: jest.fn(),
    getAll: jest.fn().mockReturnValue([]),
  },
}));

// info 引入被测模块
import {
  startAiTurnTrace,
  startAiChildTurnSpan,
  deriveRootSpanId,
} from '../AiTurnTrace';
import { observabilitySinks } from '../../sinks/ObservabilitySinkRegistry';
import {
  context,
  SpanStatusCode,
  type Span,
  type SpanContext,
  type SpanOptions,
  type Tracer,
} from '@opentelemetry/api';

// info 自定义伪 Span 收集器,记录所有 span 操作
class FakeSpan implements Span {
  readonly spanContextValue: SpanContext;
  readonly _attributes: Record<string, unknown> = {};
  readonly _events: Array<{ name: string; attributes?: unknown }> = [];
  readonly _status: { code: SpanStatusCode; message?: string } | undefined = undefined;
  _ended = false;
  _exceptionRecorded?: Error;
  _name: string;

  constructor(name: string, traceId: string, spanId: string) {
    this._name = name;
    this.spanContextValue = {
      traceId,
      spanId,
      traceFlags: 1,
    };
  }

  spanContext(): SpanContext {
    return this.spanContextValue;
  }
  setAttribute(key: string, value: unknown): this {
    this._attributes[key] = value;
    return this;
  }
  setAttributes(attrs: Record<string, unknown>): this {
    for (const [k, v] of Object.entries(attrs)) this._attributes[k] = v;
    return this;
  }
  addEvent(name: string, attributes?: unknown): this {
    this._events.push({ name, attributes });
    return this;
  }
  setStatus(status: { code: SpanStatusCode; message?: string }): this {
    (this as { _status?: typeof status })._status = status;
    return this;
  }
  recordException(error: Error, _attributes?: unknown): this {
    this._exceptionRecorded = error;
    return this;
  }
  end(_endTime?: number): void {
    this._ended = true;
  }
  isRecording(): boolean {
    return !this._ended;
  }
  updateName(name: string): this {
    this._name = name;
    return this;
  }
  addLink(_link: unknown): this {
    return this;
  }
  addLinks(_links: unknown[]): this {
    return this;
  }
}

// info 构造伪 tracer 工厂(每次 startSpan 创建新 FakeSpan)
function createFakeTracer(): { tracer: Tracer; spans: FakeSpan[] } {
  const spans: FakeSpan[] = [];
  let counter = 0;
  const tracer: Tracer = {
    startSpan(name: string, _options?: SpanOptions, _ctx = context.active()): Span {
      counter += 1;
      const traceId = 'traceid-' + counter.toString().padStart(24, '0');
      const spanId = 'spanid-' + counter.toString().padStart(9, '0');
      const span = new FakeSpan(name, traceId, spanId);
      spans.push(span);
      return span;
    },
    startActiveSpan(
      _name: string,
      _options?: SpanOptions | unknown,
      _ctx?: unknown,
      _fn?: unknown,
    ): unknown {
      return undefined;
    },
  };
  return { tracer, spans };
}

// info 测试前重置 sinks mock 调用记录
beforeEach(() => {
  jest.clearAllMocks();
});

// info 测试组:startAiTurnTrace 根 span 创建
describe('AiTurnTrace - startAiTurnTrace', () => {
  // info 测试用例:创建句柄包含 traceId/rootSpanId
  it('创建句柄并暴露 traceId 和 rootSpanId', () => {
    // info 准备伪 tracer
    const { tracer } = createFakeTracer();

    // info 启动根 span
    const handle = startAiTurnTrace('chat.stream.topic1', {}, { topicId: 'topic1' }, tracer);

    // info 断言句柄字段非空
    expect(handle.traceId).toBeTruthy();
    expect(handle.rootSpanId).toBeTruthy();
    expect(handle.rootSpan).toBeDefined();
  });

  // info 测试用例:meta 字段被写入 span 属性
  it('meta 中的 topicId 和 modelName 被写入 span 属性', () => {
    // info 准备伪 tracer
    const { tracer, spans } = createFakeTracer();

    // info 启动根 span
    startAiTurnTrace(
      'chat.stream.topic2',
      {},
      { topicId: 'topic2', modelName: 'gpt-4' },
      tracer,
    );

    // info 断言属性已写入
    expect(spans[0]._attributes['trace.topicId']).toBe('topic2');
    expect(spans[0]._attributes['trace.modelName']).toBe('gpt-4');
  });

  // info 测试用例:registerTraceMeta 被调用
  it('启动后向 sinks 注册 traceMeta', () => {
    // info 准备伪 tracer
    const { tracer } = createFakeTracer();

    // info 启动根 span
    startAiTurnTrace('test.span', {}, { topicId: 't1', modelName: 'm1' }, tracer);

    // info 断言 registerTraceMeta 被调用
    expect(observabilitySinks.registerTraceMeta).toHaveBeenCalledTimes(1);
    const args = (observabilitySinks.registerTraceMeta as jest.Mock).mock.calls[0];
    expect(args[1]).toEqual({ topicId: 't1', modelName: 'm1' });
  });

  // info 测试用例:addEvent 代理到 span
  it('addEvent 调用透传到 span', () => {
    // info 准备伪 tracer
    const { tracer, spans } = createFakeTracer();

    // info 启动并追加事件
    const handle = startAiTurnTrace('test.event', {}, { topicId: 't1' }, tracer);
    handle.addEvent('user_message_received', { size: 100 });

    // info 断言 span 收到事件
    expect(spans[0]._events).toHaveLength(1);
    expect(spans[0]._events[0].name).toBe('user_message_received');
  });

  // info 测试用例:end('ok') 设置 OK 状态并关闭 span
  it("end('ok') 设置 OK 状态并关闭 span", () => {
    // info 准备伪 tracer
    const { tracer, spans } = createFakeTracer();

    // info 启动并以 ok 结束
    const handle = startAiTurnTrace('test.ok', {}, { topicId: 't1' }, tracer);
    handle.end('ok');

    // info 断言状态和结束
    expect(spans[0]._ended).toBe(true);
    expect(spans[0]._status?.code).toBe(SpanStatusCode.OK);
  });

  // info 测试用例:end('error') 设置 ERROR 状态并记录异常
  it("end('error') 设置 ERROR 状态并记录异常", () => {
    // info 准备伪 tracer
    const { tracer, spans } = createFakeTracer();

    // info 启动并以 error 结束
    const handle = startAiTurnTrace('test.err', {}, { topicId: 't1' }, tracer);
    const err = new Error('boom');
    handle.end('error', err);

    // info 断言状态和异常记录
    expect(spans[0]._status?.code).toBe(SpanStatusCode.ERROR);
    expect(spans[0]._status?.message).toBe('boom');
    expect(spans[0]._exceptionRecorded).toBe(err);
  });

  // info 测试用例:end 默认走 ok 状态
  it('end() 默认走 ok 状态', () => {
    // info 准备伪 tracer
    const { tracer, spans } = createFakeTracer();

    // info 启动并默认结束
    const handle = startAiTurnTrace('test.default', {}, { topicId: 't1' }, tracer);
    handle.end();

    // info 断言默认 ok
    expect(spans[0]._status?.code).toBe(SpanStatusCode.OK);
  });

  // info 测试用例:end 后触发 writeSpanEntity
  it('end 后触发 sinks.writeSpanEntity', () => {
    // info 准备伪 tracer
    const { tracer } = createFakeTracer();

    // info 启动并结束
    const handle = startAiTurnTrace('test.write', {}, { topicId: 'tw' }, tracer);
    handle.end();

    // info 断言 writeSpanEntity 被调用
    expect(observabilitySinks.writeSpanEntity).toHaveBeenCalledTimes(1);
    const spanEntity = (observabilitySinks.writeSpanEntity as jest.Mock).mock.calls[0][0];
    expect(spanEntity.topicId).toBe('tw');
    expect(spanEntity.isEnd).toBe(true);
  });

  // info 测试用例:end('aborted') 设置 aborted ERROR 状态
  it("end('aborted') 设置 aborted ERROR 状态", () => {
    // info 准备伪 tracer
    const { tracer, spans } = createFakeTracer();

    // info 启动并以 aborted 结束
    const handle = startAiTurnTrace('test.aborted', {}, { topicId: 't1' }, tracer);
    handle.end('aborted');

    // info 断言状态
    expect(spans[0]._status?.code).toBe(SpanStatusCode.ERROR);
    expect(spans[0]._status?.message).toBe('aborted');
  });
});

// info 测试组:toAgentRuntimeTraceContext 运行时上下文派生
describe('AiTurnTrace - toAgentRuntimeTraceContext', () => {
  // info 测试用例:缺少 sessionId/turnId 时返回 undefined
  it('缺少 sessionId 或 turnId 时返回 undefined', () => {
    // info 准备伪 tracer
    const { tracer } = createFakeTracer();

    // info 仅传 topicId 不传 sessionId/turnId
    const handle = startAiTurnTrace('test.ctx', {}, { topicId: 't1' }, tracer);

    // info 断言返回 undefined
    expect(handle.toAgentRuntimeTraceContext()).toBeUndefined();
  });

  // info 测试用例:提供完整元信息时返回上下文
  it('提供完整 sessionId/turnId 时返回上下文', () => {
    // info 准备伪 tracer
    const { tracer } = createFakeTracer();

    // info 启动并派生上下文
    const handle = startAiTurnTrace(
      'test.full',
      {},
      { topicId: 't1', sessionId: 's1', turnId: 'turn1', modelName: 'gpt' },
      tracer,
    );
    const ctx = handle.toAgentRuntimeTraceContext();

    // info 断言上下文字段完整
    expect(ctx).toBeDefined();
    expect(ctx?.topicId).toBe('t1');
    expect(ctx?.sessionId).toBe('s1');
    expect(ctx?.turnId).toBe('turn1');
    expect(ctx?.modelName).toBe('gpt');
    expect(ctx?.traceId).toBe(handle.traceId);
    expect(ctx?.rootSpanId).toBe(handle.rootSpanId);
  });
});

// info 测试组:startAiChildTurnSpan 子 span 创建
describe('AiTurnTrace - startAiChildTurnSpan', () => {
  // info 测试用例:子 span 使用提供的 traceId
  it('子 span 不报错并返回有效句柄', () => {
    // info 准备伪 tracer
    const { tracer } = createFakeTracer();

    // info 启动子 span
    const handle = startAiChildTurnSpan(
      'test.child',
      {},
      { topicId: 't1' },
      'parent-trace-id',
      tracer,
    );

    // info 断言句柄可用(由于伪 tracer 不真正使用 parent 上下文,这里只验证 API 契约)
    expect(handle).toBeDefined();
    expect(typeof handle.end).toBe('function');
  });
});

// info 测试组:deriveRootSpanId 从 traceId 派生 spanId
describe('AiTurnTrace - deriveRootSpanId', () => {
  // info 测试用例:traceId 长度足够时取前 16 字符
  it('traceId 长度 >= 16 时取前 16 字符', () => {
    // info 32 字符 traceId
    const traceId = '0123456789abcdef0123456789abcdef';
    expect(deriveRootSpanId(traceId)).toBe('0123456789abcdef');
  });

  // info 测试用例:traceId 不足 16 字符时填充 0
  it('traceId 不足 16 字符时右侧填充 0', () => {
    // info 短 traceId
    expect(deriveRootSpanId('short')).toBe('short'.padEnd(16, '0'));
  });

  // info 测试用例:相同 traceId 派生相同 spanId(稳定性)
  it('相同 traceId 派生稳定 spanId', () => {
    // info 同一 traceId 两次调用结果一致
    const traceId = 'aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbb';
    expect(deriveRootSpanId(traceId)).toBe(deriveRootSpanId(traceId));
  });

  // info 测试用例:正好 16 字符时原样返回
  it('正好 16 字符时原样返回', () => {
    // info 16 字符边界
    expect(deriveRootSpanId('0123456789abcdef')).toBe('0123456789abcdef');
  });
});
