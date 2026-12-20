/**
 * @jest-environment node
 */
// dshTrace 单元测试：0.3 工具结果消息新形态与 span 状态结算
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import type { AgentRuntimeTraceContext } from '../../../observability';
import { DshTraceRecorder } from '../dshTrace';
import { dshAssistantMessageData, dshEvent, dshToolCallData, dshToolResultData } from './helpers/dshEventFixtures';

// 固定宿主 trace 上下文（traceId 32 位十六进制、spanId 16 位十六进制）
const traceContext: AgentRuntimeTraceContext = {
  topicId: 'topic-1',
  traceId: '0123456789abcdef0123456789abcdef',
  sessionId: 'session-1',
  turnId: 'turn-1',
  rootSpanId: '0123456789abcdef',
};

describe('DshTraceRecorder', () => {
  let exporter: InMemorySpanExporter;
  let provider: BasicTracerProvider;

  beforeEach(() => {
    exporter = new InMemorySpanExporter();
    provider = new BasicTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(exporter)],
    });
    trace.setGlobalTracerProvider(provider);
  });

  afterEach(async () => {
    await provider.shutdown();
    trace.disable();
  });

  it('step/start 到 assistant/message 产出带用量与响应模型的 provider span', () => {
    const recorder = new DshTraceRecorder(() => traceContext, { provider: 'test-provider', model: 'test-model' });
    recorder.handleEvent(dshEvent('step/start', { turn: 1, step: 1 }, 1));
    recorder.handleEvent(
      dshEvent(
        'assistant/message',
        dshAssistantMessageData({
          turn: 1,
          step: 1,
          content: [{ type: 'text', text: '你好' }],
          usage: {
            inputTokens: 10,
            outputTokens: 5,
            cacheReadTokens: 2,
            cacheWriteTokens: 3,
            reasoningTokens: 1,
          },
          model: 'reply-model',
        }),
        2,
      ),
    );

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    const span = spans[0];
    expect(span.name).toBe('dsh.generate_content');
    expect(span.kind).toBe(SpanKind.CLIENT);
    expect(span.status).toEqual({ code: SpanStatusCode.OK });
    expect(span.attributes).toEqual(
      expect.objectContaining({
        'trace.topicId': 'topic-1',
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': 'test-provider',
        'gen_ai.request.model': 'test-model',
        'gen_ai.response.model': 'reply-model',
        // 计费输入 = input + cacheRead + cacheWrite
        'gen_ai.usage.input_tokens': 15,
        'gen_ai.usage.output_tokens': 5,
        'gen_ai.usage.cache_read_tokens': 2,
        'gen_ai.usage.cache_write_tokens': 3,
        'gen_ai.usage.reasoning_tokens': 1,
      }),
    );
  });

  it('tool/result 读取消息调用身份与 isError/error 标记产出成功与失败工具 span', () => {
    const recorder = new DshTraceRecorder(() => traceContext, { provider: 'test-provider', model: 'test-model' });
    recorder.handleEvent(dshEvent('tool/call', dshToolCallData({ callId: 'c1', name: 'bash' }), 1));
    recorder.handleEvent(
      dshEvent(
        'tool/result',
        dshToolResultData({ toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }] }),
        2,
      ),
    );
    recorder.handleEvent(dshEvent('tool/call', dshToolCallData({ callId: 'c2', name: 'bash' }), 3));
    recorder.handleEvent(
      dshEvent(
        'tool/result',
        dshToolResultData({
          toolCallId: 'c2',
          content: [{ type: 'text', text: '失败' }],
          isError: true,
          error: { name: 'ToolError', code: 'E_FAIL' },
        }),
        4,
      ),
    );

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(2);
    expect(spans[0].name).toBe('dsh.execute_tool');
    expect(spans[0].kind).toBe(SpanKind.INTERNAL);
    expect(spans[0].attributes).toEqual(
      expect.objectContaining({
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.tool.name': 'bash',
        'gen_ai.tool.call.id': 'c1',
      }),
    );
    expect(spans[0].status).toEqual({ code: SpanStatusCode.OK });
    expect(spans[1].attributes).toEqual(expect.objectContaining({ 'gen_ai.tool.call.id': 'c2' }));
    expect(spans[1].status).toEqual({ code: SpanStatusCode.ERROR, message: 'bash 失败' });
  });

  it('关闭录制器时结算挂起工具 span 为失败', () => {
    const recorder = new DshTraceRecorder(() => traceContext, { provider: 'test-provider', model: 'test-model' });
    recorder.handleEvent(dshEvent('tool/call', dshToolCallData({ callId: 'c3', name: 'read_file' }), 1));
    recorder.close('连接已关闭');

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].status).toEqual({ code: SpanStatusCode.ERROR, message: '连接已关闭' });
  });

  it('无上下文时不产出 span 且不抛错', () => {
    const recorder = new DshTraceRecorder(() => undefined, { provider: 'test-provider', model: 'test-model' });
    recorder.handleEvent(dshEvent('tool/call', dshToolCallData({ callId: 'c4', name: 'bash' }), 1));
    recorder.handleEvent(
      dshEvent(
        'tool/result',
        dshToolResultData({ toolCallId: 'c4', content: [{ type: 'text', text: 'ok' }] }),
        2,
      ),
    );
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});
