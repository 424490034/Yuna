/**
 * @jest-environment node
 */
// info AiSdkSpanAdapter 单元测试
// info Y9 修复验证：toAttributeValue 安全转换 + extractTokenUsage 关键路径
// info 通过 convertToSpanEntity 公开 API 间接测试私有方法

// info mock logger 模块（避免 config.ts / appPath 依赖链）
// info 路径：adapters/aiSdk/__tests__/ → 5 个 ../ → utils/logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  },
}));

import { SpanKind, SpanStatusCode, TraceFlags } from '@opentelemetry/api';

import { AiSdkSpanAdapter } from '../aiSdkSpanAdapter';
import type { Span } from '@opentelemetry/api';

// info 辅助：构造测试用 Span（模拟 AI SDK span 内部字段）
interface TestSpanInternals {
  _attributes?: Record<string, unknown>;
  _events?: unknown[];
  name?: string;
  startTime?: [number, number];
  endTime?: [number, number] | null;
  status?: { code: SpanStatusCode; message?: string };
  kind?: SpanKind;
  ended?: boolean;
  parentSpanContext?: { spanId?: string };
  links?: unknown[];
}

function createTestSpan(overrides: TestSpanInternals = {}): Span {
  // info 先构造 unknown 类型的对象字面量，避免 Span & TestSpanInternals 交叉类型严格检查
  const span: Record<string, unknown> = {
    spanContext: () => ({
      spanId: 'test-span-id',
      traceId: 'test-trace-id',
      traceFlags: TraceFlags.NONE,
    }),
    setAttribute: jest.fn(),
    setAttributes: jest.fn(),
    addEvent: jest.fn(),
    setStatus: jest.fn(),
    updateName: jest.fn(),
    end: jest.fn(),
    isRecording: () => true,
    recordException: jest.fn(),
    _attributes: overrides._attributes ?? {},
    _events: overrides._events ?? [],
    name: overrides.name ?? 'ai.test',
    startTime: overrides.startTime ?? [1000, 0],
    endTime: overrides.endTime ?? [2000, 0],
    status: overrides.status ?? { code: SpanStatusCode.UNSET },
    kind: overrides.kind ?? SpanKind.INTERNAL,
    ended: overrides.ended ?? true,
    parentSpanContext: overrides.parentSpanContext,
    links: overrides.links ?? [],
  };
  return span as unknown as Span;
}

describe('AiSdkSpanAdapter.convertToSpanEntity', () => {
  // info AC-01: 基本转换 — span 字段映射到 SpanEntity
  it('基本字段映射正确', () => {
    const span = createTestSpan({
      name: 'ai.generateText',
      _attributes: { 'ai.operationId': 'ai.generateText' },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-123',
      modelName: 'gpt-4',
    });

    expect(entity.id).toBe('test-span-id');
    expect(entity.traceId).toBe('test-trace-id');
    expect(entity.name).toBe('ai.generateText');
    expect(entity.topicId).toBe('topic-123');
    expect(entity.modelName).toBe('gpt-4');
    expect(entity.isEnd).toBe(true);
  });

  // info AC-02: token usage 从 ai.usage.inputTokens/outputTokens 提取（AI SDK v6 keys）
  it('从 ai.usage.inputTokens/outputTokens 提取 token usage', () => {
    const span = createTestSpan({
      _attributes: {
        'ai.operationId': 'ai.generateText',
        'ai.usage.inputTokens': 100,
        'ai.usage.outputTokens': 50,
        'ai.usage.totalTokens': 150,
      },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-1',
    });

    expect(entity.usage).toEqual({
      prompt_tokens: 100,
      completion_tokens: 50,
      total_tokens: 150,
    });
  });

  // info AC-03: token usage 从 legacy keys 提取（promptTokens/completionTokens）
  it('从 legacy keys 提取 token usage', () => {
    const span = createTestSpan({
      _attributes: {
        'ai.operationId': 'ai.generateText',
        'ai.usage.promptTokens': 80,
        'ai.usage.completionTokens': 40,
      },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-1',
    });

    expect(entity.usage).toEqual({
      prompt_tokens: 80,
      completion_tokens: 40,
      total_tokens: 120,
    });
  });

  // info AC-04: 无 token usage 的 span 返回 undefined usage
  it('无 token usage 的 span 返回 undefined', () => {
    const span = createTestSpan({
      _attributes: { 'ai.operationId': 'ai.toolCall' },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-1',
    });

    expect(entity.usage).toBeUndefined();
  });

  // info AC-05: toAttributeValue 标量直接保留（Y9 修复）
  it('inputs 为对象时序列化为 JSON 字符串', () => {
    const span = createTestSpan({
      _attributes: {
        'ai.operationId': 'ai.generateText',
        'ai.prompt': 'Hello world',
      },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-1',
    });

    // info 源码逻辑：ai.prompt 字符串 → parseAttributeValue 返回原值（JSON.parse 失败回退）
    // info inputs = { prompt: 'Hello world' } → toAttributeValue 走 JSON.stringify 分支
    // info 期望序列化后是合法 JSON，可解析还原出 prompt 字段
    const inputs = entity.attributes?.inputs as string;
    expect(typeof inputs).toBe('string');
    const parsed = JSON.parse(inputs);
    expect(parsed).toEqual({ prompt: 'Hello world' });
  });

  // info AC-06: toAttributeValue 复杂对象序列化为 JSON 字符串（Y9 修复）
  it('inputs 为复杂对象时序列化为 JSON 字符串', () => {
    const span = createTestSpan({
      _attributes: {
        'ai.operationId': 'ai.generateText.doGenerate',
        'ai.prompt.messages': '[{"role":"user","content":"hi"}]',
      },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-1',
    });

    // info inputs 是对象，toAttributeValue 用 JSON.stringify 序列化
    const inputs = entity.attributes?.inputs as string;
    expect(typeof inputs).toBe('string');
    // info 序列化后是合法 JSON，可解析还原
    const parsed = JSON.parse(inputs);
    expect(parsed).toHaveProperty('messages');
  });

  // info AC-07: parentSpanContext.spanId 提取为 parentId
  it('parentSpanContext.spanId 提取为 parentId', () => {
    const span = createTestSpan({
      parentSpanContext: { spanId: 'parent-id' },
    });

    const entity = AiSdkSpanAdapter.convertToSpanEntity({
      span,
      topicId: 'topic-1',
    });

    expect(entity.parentId).toBe('parent-id');
  });

  // info AC-08: span tag 按 operationId 精确分类
  it('span tag 按 operationId 精确分类', () => {
    const cases = [
      { operationId: 'ai.generateText', expectedTag: 'LLM-GENERATE' },
      { operationId: 'ai.streamText', expectedTag: 'LLM-STREAM' },
      { operationId: 'ai.generateText.doGenerate', expectedTag: 'PROVIDER-GENERATE' },
      { operationId: 'ai.streamText.doStream', expectedTag: 'PROVIDER-STREAM' },
      { operationId: 'ai.toolCall', expectedTag: 'TOOL-CALL' },
      { operationId: 'ai.generateImage', expectedTag: 'IMAGE' },
      { operationId: 'ai.embed', expectedTag: 'EMBEDDING' },
    ];

    for (const { operationId, expectedTag } of cases) {
      const span = createTestSpan({
        _attributes: { 'ai.operationId': operationId },
      });
      const entity = AiSdkSpanAdapter.convertToSpanEntity({
        span,
        topicId: 'topic-1',
      });
      expect(entity.attributes?.tags).toBe(expectedTag);
    }
  });
});
