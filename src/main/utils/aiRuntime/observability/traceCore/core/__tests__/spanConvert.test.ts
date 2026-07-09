/**
 * @jest-environment node
 */
// info spanConvert 单元测试
// info Y2 修复验证：convertSpanToSpanEntity 类型转换 + modelName type guard

import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

import { convertSpanToSpanEntity } from '../spanConvert';

// info 辅助：构造测试用 ReadableSpan
function createReadableSpan(overrides: Partial<ReadableSpan> = {}): ReadableSpan {
  const baseSpan: ReadableSpan = {
    name: 'ai.test',
    kind: SpanKind.INTERNAL,
    spanContext: () => ({
      spanId: 'test-span-id',
      traceId: 'test-trace-id',
      traceFlags: 0,
    }),
    parentSpanContext: undefined,
    startTime: [1000, 0],
    endTime: [2000, 0],
    ended: true,
    status: { code: SpanStatusCode.OK },
    attributes: {},
    links: [],
    events: [],
    duration: [1, 0],
    resource: {
      attributes: {},
      merge: () => ({} as never),
    },
    instrumentationScope: {
      name: 'test',
    },
  } as unknown as ReadableSpan;
  return { ...baseSpan, ...overrides } as ReadableSpan;
}

describe('spanConvert.convertSpanToSpanEntity', () => {
  // info AC-01: 基本 span 转换字段映射正确
  it('基本 span 字段映射正确', () => {
    const span = createReadableSpan();
    const entity = convertSpanToSpanEntity(span);

    expect(entity.id).toBe('test-span-id');
    expect(entity.traceId).toBe('test-trace-id');
    expect(entity.parentId).toBe('');
    expect(entity.name).toBe('ai.test');
    expect(entity.startTime).toBe(1000 * 1e3);
    expect(entity.endTime).toBe(2000 * 1e3);
    expect(entity.isEnd).toBe(true);
    expect(entity.status).toBe('OK');
    expect(entity.kind).toBe('INTERNAL');
  });

  // info AC-02: modelName 字符串类型保留
  it('modelName 为字符串时保留', () => {
    const span = createReadableSpan({
      attributes: { modelName: 'gpt-4' } as never,
    });
    const entity = convertSpanToSpanEntity(span);

    expect(entity.modelName).toBe('gpt-4');
  });

  // info AC-03: modelName 非字符串类型忽略（Y2 延伸修复 — type guard）
  it('modelName 为数字时返回 undefined', () => {
    const span = createReadableSpan({
      attributes: { modelName: 42 } as never,
    });
    const entity = convertSpanToSpanEntity(span);

    expect(entity.modelName).toBeUndefined();
  });

  // info AC-04: modelName 为数组时忽略
  it('modelName 为数组时返回 undefined', () => {
    const span = createReadableSpan({
      attributes: { modelName: ['gpt-4'] } as never,
    });
    const entity = convertSpanToSpanEntity(span);

    expect(entity.modelName).toBeUndefined();
  });

  // info AC-05: endTime 为 undefined 时返回 null（Y2 修复）
  it('endTime 未设置时返回 null', () => {
    const span = createReadableSpan({
      endTime: undefined,
    });
    const entity = convertSpanToSpanEntity(span);

    expect(entity.endTime).toBeNull();
  });

  // info AC-06: parentSpanContext 存在时 parentId 提取
  it('parentSpanContext 存在时 parentId 提取', () => {
    const span = createReadableSpan({
      parentSpanContext: { spanId: 'parent-span-id', traceId: 'trace', traceFlags: 0, isRemote: false },
    } as never);
    const entity = convertSpanToSpanEntity(span);

    expect(entity.parentId).toBe('parent-span-id');
  });

  // info AC-07: attributes 浅拷贝（不引用原 span.attributes）
  it('attributes 浅拷贝不引用原对象', () => {
    const attrs = { foo: 'bar' } as never;
    const span = createReadableSpan({ attributes: attrs });
    const entity = convertSpanToSpanEntity(span);

    expect(entity.attributes).toEqual({ foo: 'bar' });
    expect(entity.attributes).not.toBe(attrs);
  });
});
