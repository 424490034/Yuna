// info AiSdkSpanAdapter — AI SDK telemetry 数据 → SpanEntity 转换器
// info 读取 AI SDK span 的内部字段（_attributes/_events 等），提取 token usage/inputs/outputs
// info AI SDK 层级：ai.xxx 是顶层，ai.xxx.xxx 是子层
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
//
// info Y6 锁定：依赖 AI SDK v6 attribute keys 契约（ai.usage.inputTokens/outputTokens、
// info ai.prompt.messages、ai.response.text/toolCalls、ai.operationId 等）
// info 升级 ai 包到 v7+ 前必须验证这些 keys 仍然有效，否则 token 提取/inputs 提取会静默失效
// info package.json 已用 ~6.0.143 锁定 minor 版本，禁止自动升级到 v6.x 之外
//
// info 拆分说明：原 582 行单文件按职责拆分到 extractors/converters/filters/ 子目录
// info 本文件仅保留对外 API（convertToSpanEntity）+ 4 个简单辅助方法（formatSpanName/convertSpanStatus/convertSpanKind/convertTimestamp）
// info 复杂提取逻辑（token usage/inputs/outputs/span tag/type-specific data/filter/value 转换）已迁移到子模块

import { aiLogger } from '../../../../logger';
import type { SpanEntity } from '../../traceCore/types/config';
import type { Span } from '@opentelemetry/api';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';

import { extractTokenUsage } from './extractors/tokenUsageExtractor';
import { extractInputsOutputs } from './extractors/inputsOutputsExtractor';
import { extractSpanTag } from './extractors/spanTagClassifier';
import { extractModelFromAttributes, extractSpanTypeSpecificData } from './extractors/spanTypeSpecificExtractor';
import { filterRelevantAttributes } from './filters/attributeFilter';
import { toAttributeValue } from './converters/valueConverter';

// info AI SDK span 数据
export interface AiSdkSpanData {
  // info OTel Span 实例
  span: Span;
  // info 会话标识
  topicId?: string;
  // info 模型名称
  modelName?: string;
}

// info 扩展接口 — 访问 span 内部字段
// info OTel SDK 不同版本暴露不同的内部访问器，这里覆盖所有已知路径
interface SpanWithInternals extends Span {
  // info SDK 内部属性存储
  _attributes?: Record<string, unknown>;
  // info SDK 内部 spanData 嵌套
  _spanData?: { attributes?: Record<string, unknown> };
  // info SDK 内部事件存储
  _events?: unknown[];
  // info SDK v2 可能的属性访问器
  getAttributes?(): Record<string, unknown>;
  // info 某些 SDK 版本直接暴露 attributes 属性
  attributes?: Record<string, unknown>;
  // info span 名称
  name?: string;
  // info 开始时间 [秒, 纳秒]
  startTime?: [number, number];
  // info 结束时间 [秒, 纳秒]
  endTime?: [number, number] | null;
  // info span 状态
  status?: { code: SpanStatusCode; message?: string };
  // info span 类型
  kind?: SpanKind;
  // info 是否已结束
  ended?: boolean;
  // info OTel SDK v2 的父 span 上下文（v1 的 parentSpanId 字符串已移除）
  parentSpanContext?: { spanId?: string };
  // info span links
  links?: unknown[];
}

export class AiSdkSpanAdapter {
  // info 将 AI SDK span 转换为 SpanEntity
  static convertToSpanEntity(spanData: AiSdkSpanData): SpanEntity {
    const { span, topicId, modelName } = spanData;
    const spanContext = span.spanContext();

    // info 通过各种 SDK 可能暴露的内部访问器读取 span 数据
    const spanWithInternals = span as SpanWithInternals;
    let attributes: Record<string, unknown> = {};
    let events: unknown[] = [];
    let spanName = 'unknown';
    let spanStatus = { code: SpanStatusCode.UNSET };
    let spanKind = SpanKind.INTERNAL;
    let startTime: [number, number] = [0, 0];
    let endTime: [number, number] | null = null;
    let ended = false;
    let parentSpanId = '';
    let links: unknown[] = [];

    // info 解析 span attributes — 尝试多个内部访问器
    if (spanWithInternals._attributes) {
      attributes = spanWithInternals._attributes;
    } else if (typeof spanWithInternals.getAttributes === 'function') {
      attributes = spanWithInternals.getAttributes();
    } else if (spanWithInternals.attributes) {
      attributes = spanWithInternals.attributes;
    } else if (spanWithInternals._spanData?.attributes) {
      attributes = spanWithInternals._spanData.attributes;
    } else {
      aiLogger.warn('[AiSdkSpanAdapter] 无法读取 span attributes，使用默认值', {
        availableKeys: Object.keys(span),
        spanType: span.constructor.name,
      });
    }

    // info 读取其余 span 字段
    if (spanWithInternals._events) {
      events = spanWithInternals._events;
    }
    if (spanWithInternals.name) {
      spanName = spanWithInternals.name;
    }
    if (spanWithInternals.status) {
      spanStatus = spanWithInternals.status;
    }
    if (spanWithInternals.kind !== undefined) {
      spanKind = spanWithInternals.kind;
    }
    if (spanWithInternals.startTime) {
      startTime = spanWithInternals.startTime;
    }
    if (spanWithInternals.endTime) {
      endTime = spanWithInternals.endTime;
    }
    if (spanWithInternals.ended !== undefined) {
      ended = spanWithInternals.ended;
    }
    // info OTel SDK v2 暴露父 span 为 parentSpanContext；v1 的 parentSpanId 字符串已移除
    if (spanWithInternals.parentSpanContext?.spanId) {
      parentSpanId = spanWithInternals.parentSpanContext.spanId;
    }
    // info 回退：从 attributes 读取注入的 parentSpanId
    if (!parentSpanId) {
      const attrParent = attributes['trace.parentSpanId'];
      if (typeof attrParent === 'string') parentSpanId = attrParent;
    }
    if (spanWithInternals.links) {
      links = spanWithInternals.links;
    }

    // info 提取 AI SDK 特定数据（调用子模块纯函数）
    const tokenUsage = extractTokenUsage(attributes);
    const { inputs, outputs } = extractInputsOutputs(attributes);
    const formattedSpanName = AiSdkSpanAdapter.formatSpanName(spanName);
    const spanTag = extractSpanTag(spanName, attributes);
    const typeSpecificData = extractSpanTypeSpecificData(attributes);
    const extractedModelName = extractModelFromAttributes(attributes);

    // info 转换为 SpanEntity 格式
    const spanEntity: SpanEntity = {
      id: spanContext.spanId,
      name: formattedSpanName,
      parentId: parentSpanId,
      traceId: spanContext.traceId,
      status: AiSdkSpanAdapter.convertSpanStatus(spanStatus.code),
      kind: AiSdkSpanAdapter.convertSpanKind(spanKind),
      attributes: {
        ...filterRelevantAttributes(attributes),
        ...typeSpecificData,
        // info Y9 修复：用 toAttributeValue 安全转换 unknown → AttributeValue，消除 as AttributeValue 断言
        // info 复杂对象序列化为 JSON 字符串（以 { 开头），下游 mergeAttributes 会 JSON.parse 还原后深合并
        ...(inputs !== undefined ? { inputs: toAttributeValue(inputs) } : {}),
        ...(outputs !== undefined ? { outputs: toAttributeValue(outputs) } : {}),
        tags: spanTag,
        modelName: modelName || extractedModelName || '',
      },
      isEnd: ended,
      events: events as SpanEntity['events'],
      startTime: AiSdkSpanAdapter.convertTimestamp(startTime),
      endTime: endTime ? AiSdkSpanAdapter.convertTimestamp(endTime) : null,
      links: links as SpanEntity['links'],
      topicId: topicId,
      usage: tokenUsage,
      modelName: modelName || extractedModelName,
    };

    return spanEntity;
  }

  // info 格式化 span 名称 — 处理 AI SDK 层级
  private static formatSpanName(name: string): string {
    // info AI SDK span 名可能是 ai.generateText、ai.streamText.doStream 等
    // info 保留原名；如需格式化可在此添加逻辑
    if (name.startsWith('ai.')) {
      return name;
    }
    return name;
  }

  // info 转换 span 状态码为字符串
  private static convertSpanStatus(statusCode?: SpanStatusCode): string {
    switch (statusCode) {
      case SpanStatusCode.OK:
        return 'OK';
      case SpanStatusCode.ERROR:
        return 'ERROR';
      case SpanStatusCode.UNSET:
      default:
        return 'UNSET';
    }
  }

  // info 转换 span 类型为字符串
  private static convertSpanKind(kind?: SpanKind): string {
    switch (kind) {
      case SpanKind.INTERNAL:
        return 'INTERNAL';
      case SpanKind.CLIENT:
        return 'CLIENT';
      case SpanKind.SERVER:
        return 'SERVER';
      case SpanKind.PRODUCER:
        return 'PRODUCER';
      case SpanKind.CONSUMER:
        return 'CONSUMER';
      default:
        return 'INTERNAL';
    }
  }

  // info 转换 OTel HrTime 为整数毫秒
  // info 与 trace-core 的 spanConvert 一致（纳秒项用 Math.floor）— 保证 AI SDK span 与整条链路时间表示一致
  private static convertTimestamp(timestamp: [number, number] | number): number {
    if (Array.isArray(timestamp)) {
      // info OTel 高分辨率时间戳 [秒, 纳秒]
      return timestamp[0] * 1e3 + Math.floor(timestamp[1] / 1e6);
    }
    return timestamp;
  }
}
