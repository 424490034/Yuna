// info Claude Code OTLP 适配器
// info 功能：将 Claude Code SDK 发出的 OTLP span/log JSON 转换为内部可观测性数据结构
// info   - 解析 OTLP JSON（resourceSpans / resourceLogs）
// info   - 遍历 scopeSpans / scopeLogs 提取 spans 与 logs
// info   - 校验 traceId/spanId 格式（32 位 / 16 位十六进制）
// info   - 根 span 不自指 parentSpanId
import { aiLogger } from '../../../logger';

// OTLP SpanKind 数值枚举映射
export const SPAN_KIND_MAP: Record<number, string> = {
  0: 'UNSPECIFIED',
  1: 'INTERNAL',
  2: 'SERVER',
  3: 'CLIENT',
  4: 'PRODUCER',
  5: 'CONSUMER',
};

// OTLP StatusCode 数值枚举映射
export const STATUS_CODE_MAP: Record<number, string> = {
  0: 'UNSET',
  1: 'OK',
  2: 'ERROR',
};

// 将 Unix 纳秒转换为毫秒
export function unixNanoToMillis(unixNano: string | number): number {
  const nano = typeof unixNano === 'string' ? BigInt(unixNano) : BigInt(unixNano);
  return Number(nano / BigInt(1_000_000));
}

// info OTLP Span 事件定义
interface OtlpSpanEvent {
  // info 事件名称
  name: string;
  // info 事件时间戳（Unix 纳秒，字符串形式）
  timeUnixNano: string;
  // info 事件属性
  attributes?: Record<string, unknown>;
}

// info OTLP Span 链接定义
interface OtlpSpanLink {
  // info 链接的 traceId
  traceId: string;
  // info 链接的 spanId
  spanId: string;
  // info 链接属性
  attributes?: Record<string, unknown>;
}

// info OTLP Span 状态定义
interface OtlpSpanStatus {
  // info 状态码
  code: number;
  // info 状态描述
  message?: string;
}

// info OTLP Span 实体（内部统一格式）
export interface SpanEntity {
  // info span 唯一标识（16 位十六进制）
  spanId: string;
  // info trace 唯一标识（32 位十六进制）
  traceId: string;
  // info 父 span 标识（根 span 为 undefined）
  parentSpanId?: string;
  // info span 名称
  name: string;
  // info span 类型（数值枚举）
  kind: number;
  // info 起始时间戳（Unix 纳秒，字符串形式）
  startTimeUnixNano: string;
  // info 结束时间戳（Unix 纳秒，字符串形式）
  endTimeUnixNano: string;
  // info span 属性集合
  attributes: Record<string, unknown>;
  // info span 事件列表
  events: OtlpSpanEvent[];
  // info span 链接列表
  links: OtlpSpanLink[];
  // info span 状态
  status: OtlpSpanStatus;
}

// info OTLP Log 事件（内部统一格式）
export interface ClaudeCodeOtlpLogEvent {
  // info 时间戳（Unix 纳秒，字符串形式）
  timeUnixNano: string;
  // info 严重级别数值
  severityNumber: number;
  // info 严重级别文本
  severityText: string;
  // info 日志主体
  body: unknown;
  // info 日志属性
  attributes: Record<string, unknown>;
  // info 关联的 traceId
  traceId?: string;
  // info 关联的 spanId
  spanId?: string;
}

// info OTLP 转换结果
export interface ClaudeCodeOtlpParseResult {
  // info 转换后的 span 列表
  spans: SpanEntity[];
  // info 转换后的 log 列表
  logs: ClaudeCodeOtlpLogEvent[];
}

// info 安全读取对象属性的工具函数
// info 避免频繁的类型断言，统一从 unknown 中读取字段
function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// info 安全读取数值的工具函数
function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

// info 安全读取对象类型字段（返回 unknown Record 或 undefined）
function readObject(
  value: unknown,
): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

// info 安全读取数组字段
function readArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

// info OTLP Span 上下文解析结果
export interface TraceContextResolver {
  // info 从 OTLP span 属性中提取 trace context
  resolve: (attributes: Record<string, unknown>) => {
    topicId?: string;
    sessionId?: string;
    turnId?: string;
    traceId?: string;
    modelName?: string;
    rootSpanId?: string;
  };
}

// info Claude Code OTLP 适配器
// info 将 OTLP JSON 转换为内部 span/log 数据结构
export class ClaudeCodeOtlpAdapter {
  // info 解析 OTLP JSON body 并转换为内部格式
  parse(body: string | Buffer): ClaudeCodeOtlpParseResult {
    // info 结果容器
    const result: ClaudeCodeOtlpParseResult = { spans: [], logs: [] };

    // info 将 body 转为字符串
    const bodyStr = typeof body === 'string' ? body : body.toString('utf8');

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyStr);
    } catch (err: unknown) {
      aiLogger.warn('[OtlpAdapter] body JSON 解析失败', err);
      return result;
    }

    // info 顶层必须是对象
    const root = readObject(parsed);
    if (!root) {
      return result;
    }

    // info 提取并转换 resourceSpans → spans
    const resourceSpans = readArray(root.resourceSpans);
    if (resourceSpans) {
      for (const rsRaw of resourceSpans) {
        const rs = readObject(rsRaw);
        if (!rs) {
          continue;
        }
        const scopeSpans = readArray(rs.scopeSpans);
        if (!scopeSpans) {
          continue;
        }
        for (const ssRaw of scopeSpans) {
          const ss = readObject(ssRaw);
          if (!ss) {
            continue;
          }
          const spans = readArray(ss.spans);
          if (!spans) {
            continue;
          }
          for (const spanRaw of spans) {
            const span = readObject(spanRaw);
            if (!span) {
              continue;
            }
            const converted = this.convertSpan(span);
            if (converted) {
              result.spans.push(converted);
            }
          }
        }
      }
    }

    // info 提取并转换 resourceLogs → logs
    const resourceLogs = readArray(root.resourceLogs);
    if (resourceLogs) {
      for (const rlRaw of resourceLogs) {
        const rl = readObject(rlRaw);
        if (!rl) {
          continue;
        }
        const scopeLogs = readArray(rl.scopeLogs);
        if (!scopeLogs) {
          continue;
        }
        for (const slRaw of scopeLogs) {
          const sl = readObject(slRaw);
          if (!sl) {
            continue;
          }
          const logs = readArray(sl.logRecords);
          if (!logs) {
            continue;
          }
          for (const logRaw of logs) {
            const log = readObject(logRaw);
            if (!log) {
              continue;
            }
            const converted = this.convertLog(log);
            if (converted) {
              result.logs.push(converted);
            }
          }
        }
      }
    }

    return result;
  }

  // info 从 OTLP payload 中解析 Span 实体列表
  // info 遍历 resourceSpans → scopeSpans → spans 层级
  static spansFromPayload(
    payload: unknown,
    resolveTraceContext: TraceContextResolver,
  ): Array<Record<string, unknown>> {
    const spans: Array<Record<string, unknown>> = [];
    const resourceSpans = (payload as Record<string, unknown>)?.resourceSpans as Array<Record<string, unknown>> | undefined;
    if (!resourceSpans || !Array.isArray(resourceSpans)) {
      return spans;
    }

    for (const resourceSpan of resourceSpans) {
      const resource = resourceSpan.resource as Record<string, unknown> | undefined;
      const resourceAttrs = this.extractAttributes(resource?.attributes as Array<Record<string, unknown>> | undefined);

      const scopeSpans = resourceSpan.scopeSpans as Array<Record<string, unknown>> | undefined;
      if (!scopeSpans || !Array.isArray(scopeSpans)) {
        continue;
      }

      for (const scopeSpan of scopeSpans) {
        const scope = scopeSpan.scope as Record<string, unknown> | undefined;
        const scopeAttrs = this.extractAttributes(scope?.attributes as Array<Record<string, unknown>> | undefined);

        const spanList = scopeSpan.spans as Array<Record<string, unknown>> | undefined;
        if (!spanList || !Array.isArray(spanList)) {
          continue;
        }

        for (const span of spanList) {
          const spanAttrs = this.extractAttributes(span.attributes as Array<Record<string, unknown>> | undefined);
          const allAttrs = { ...resourceAttrs, ...scopeAttrs, ...spanAttrs };
          const traceContext = resolveTraceContext.resolve(allAttrs);

          spans.push({
            traceId: span.traceId as string,
            spanId: span.spanId as string,
            parentSpanId: span.parentSpanId as string | undefined,
            name: span.name as string,
            kind: span.kind as number,
            startTime: span.startTime as string,
            endTime: span.endTime as string,
            status: span.status as Record<string, unknown> | undefined,
            attributes: spanAttrs,
            resourceAttributes: resourceAttrs,
            scopeAttributes: scopeAttrs,
            ...traceContext,
          });
        }
      }
    }

    return spans;
  }

  // info 从 OTLP payload 中解析日志事件列表
  // info 遍历 resourceLogs → scopeLogs → logRecords 层级
  static logEventsFromPayload(
    payload: unknown,
  ): Array<Record<string, unknown>> {
    const events: Array<Record<string, unknown>> = [];
    const resourceLogs = (payload as Record<string, unknown>)?.resourceLogs as Array<Record<string, unknown>> | undefined;
    if (!resourceLogs || !Array.isArray(resourceLogs)) {
      return events;
    }

    for (const resourceLog of resourceLogs) {
      const scopeLogs = resourceLog.scopeLogs as Array<Record<string, unknown>> | undefined;
      if (!scopeLogs || !Array.isArray(scopeLogs)) {
        continue;
      }

      for (const scopeLog of scopeLogs) {
        const logRecords = scopeLog.logRecords as Array<Record<string, unknown>> | undefined;
        if (!logRecords || !Array.isArray(logRecords)) {
          continue;
        }

        for (const logRecord of logRecords) {
          const attrs = this.extractAttributes(
            logRecord.attributes as Array<Record<string, unknown>> | undefined,
          );
          events.push({
            timestamp: logRecord.timeUnixNano as string ?? logRecord.observedTimeUnixNano as string,
            severity: logRecord.severityText as string ?? (logRecord.severityNumber as number)?.toString(),
            body: (logRecord.body as Record<string, unknown>)?.stringValue as string ?? '',
            attributes: attrs,
          });
        }
      }
    }

    return events;
  }

  // info 将单个 OTLP span 转换为内部 SpanEntity
  private convertSpan(
    otlpSpan: Record<string, unknown>,
  ): SpanEntity | null {
    // info 校验 traceId 与 spanId（类型守卫会收窄为 string）
    const traceId = readString(otlpSpan.traceId);
    const spanId = readString(otlpSpan.spanId);
    if (!this.isValidTraceId(traceId) || !this.isValidSpanId(spanId)) {
      return null;
    }

    // info 读取 parentSpanId（根 span 无父，不自指）
    const parentSpanIdRaw = readString(otlpSpan.parentSpanId);
    const parentSpanId =
      parentSpanIdRaw && parentSpanIdRaw.length > 0 && this.isValidSpanId(parentSpanIdRaw)
        ? parentSpanIdRaw
        : undefined;

    // info 读取 span 名称
    const name = readString(otlpSpan.name) ?? '';

    // info 读取 span kind
    const kind = readNumber(otlpSpan.kind) ?? 0;

    // info 读取起止时间戳
    const startTimeUnixNano = readString(otlpSpan.startTimeUnixNano) ?? '0';
    const endTimeUnixNano = readString(otlpSpan.endTimeUnixNano) ?? '0';

    // info 读取属性
    const attrsRaw = readObject(otlpSpan.attributes);
    const attributes: Record<string, unknown> = attrsRaw ?? {};

    // info 读取事件列表
    const eventsRaw = readArray(otlpSpan.events);
    const events: OtlpSpanEvent[] = [];
    if (eventsRaw) {
      for (const evRaw of eventsRaw) {
        const ev = readObject(evRaw);
        if (!ev) {
          continue;
        }
        const evName = readString(ev.name);
        const evTime = readString(ev.timeUnixNano);
        if (!evName || !evTime) {
          continue;
        }
        events.push({
          name: evName,
          timeUnixNano: evTime,
          attributes: readObject(ev.attributes),
        });
      }
    }

    // info 读取链接列表
    const linksRaw = readArray(otlpSpan.links);
    const links: OtlpSpanLink[] = [];
    if (linksRaw) {
      for (const lkRaw of linksRaw) {
        const lk = readObject(lkRaw);
        if (!lk) {
          continue;
        }
        const lkTraceId = readString(lk.traceId);
        const lkSpanId = readString(lk.spanId);
        if (!lkTraceId || !lkSpanId) {
          continue;
        }
        links.push({
          traceId: lkTraceId,
          spanId: lkSpanId,
          attributes: readObject(lk.attributes),
        });
      }
    }

    // info 读取状态
    const statusRaw = readObject(otlpSpan.status);
    const status: OtlpSpanStatus = {
      code: readNumber(statusRaw?.code) ?? 0,
      message: readString(statusRaw?.message),
    };

    return {
      spanId,
      traceId,
      parentSpanId,
      name,
      kind,
      startTimeUnixNano,
      endTimeUnixNano,
      attributes,
      events,
      links,
      status,
    };
  }

  // info 将单个 OTLP log 转换为内部 ClaudeCodeOtlpLogEvent
  private convertLog(
    otlpLog: Record<string, unknown>,
  ): ClaudeCodeOtlpLogEvent | null {
    // info 读取时间戳
    const timeUnixNano = readString(otlpLog.timeUnixNano) ?? '0';

    // info 读取严重级别
    const severityNumber = readNumber(otlpLog.severityNumber) ?? 0;
    const severityText = readString(otlpLog.severityText) ?? '';

    // info 读取日志主体
    const body = otlpLog.body;

    // info 读取属性
    const attrsRaw = readObject(otlpLog.attributes);
    const attributes: Record<string, unknown> = attrsRaw ?? {};

    // info 提取 traceId/spanId 关联信息（可能不存在）
    const traceId = readString(otlpLog.traceId);
    const spanId = readString(otlpLog.spanId);

    return {
      timeUnixNano,
      severityNumber,
      severityText,
      body,
      attributes,
      traceId: this.isValidTraceId(traceId) ? traceId : undefined,
      spanId: this.isValidSpanId(spanId) ? spanId : undefined,
    };
  }

  // info 校验 spanId 格式（16 位十六进制），同时作为类型守卫收窄为 string
  private isValidSpanId(id: string | undefined): id is string {
    return typeof id === 'string' && /^[0-9a-f]{16}$/.test(id);
  }

  // info 校验 traceId 格式（32 位十六进制），同时作为类型守卫收窄为 string
  private isValidTraceId(id: string | undefined): id is string {
    return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
  }

  // info 从 OTLP KeyValue 数组提取属性对象
  // info OTLP 属性格式: [{ key: 'attr_name', value: { stringValue: 'val' } }]
  private static extractAttributes(
    attrs: Array<Record<string, unknown>> | undefined,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    if (!attrs || !Array.isArray(attrs)) {
      return result;
    }
    for (const attr of attrs) {
      const key = attr.key as string;
      const value = attr.value as Record<string, unknown> | undefined;
      if (key && value) {
        result[key] = value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue ?? value;
      }
    }
    return result;
  }
}

// 从 OTLP span 属性中解析 TokenUsage
// 支持多属性名候选（llm.usage.total_tokens、gen_ai.usage.input_tokens 等）
export function resolveUsage(attributes?: Record<string, unknown>): {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
} | undefined {
  if (!attributes) {
    return undefined;
  }

  // 输入 token 候选属性名
  const inputCandidates = ['llm.usage.prompt_tokens', 'gen_ai.usage.input_tokens', 'input_tokens'];
  // 输出 token 候选属性名
  const outputCandidates = ['llm.usage.completion_tokens', 'gen_ai.usage.output_tokens', 'output_tokens'];
  // 总计 token 候选属性名
  const totalCandidates = ['llm.usage.total_tokens', 'gen_ai.usage.total_tokens', 'total_tokens'];

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let totalTokens: number | undefined;

  for (const key of inputCandidates) {
    const val = attributes[key];
    if (typeof val === 'number') {
      inputTokens = val;
      break;
    }
  }

  for (const key of outputCandidates) {
    const val = attributes[key];
    if (typeof val === 'number') {
      outputTokens = val;
      break;
    }
  }

  for (const key of totalCandidates) {
    const val = attributes[key];
    if (typeof val === 'number') {
      totalTokens = val;
      break;
    }
  }

  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) {
    return undefined;
  }

  return { inputTokens, outputTokens, totalTokens };
}

// 根据 span 名称提取 inputs/outputs 属性
export function resolveContentAttributes(
  spanName: string,
  attributes?: Record<string, unknown>,
): { inputs?: string; outputs?: string } | undefined {
  if (!attributes) {
    return undefined;
  }

  // 根据 span 名称前缀选择提取策略：
  // - llm.* → gen_ai.prompt / gen_ai.completion
  // - tool.* → tool.input / tool.output
  // - retriever.* → retriever.query / retriever.documents
  // - embedding.* → embedding.input / embedding.embeddings
  // - 默认 → inputs / outputs
  if (spanName.startsWith('llm.')) {
    const prompt = attributes['gen_ai.prompt'];
    const completion = attributes['gen_ai.completion'];
    const inputs = typeof prompt === 'string' ? prompt : undefined;
    const outputs = typeof completion === 'string' ? completion : undefined;
    return inputs || outputs ? { inputs, outputs } : undefined;
  }

  if (spanName.startsWith('tool.')) {
    const toolInput = attributes['tool.input'];
    const toolOutput = attributes['tool.output'];
    const inputs = typeof toolInput === 'string' ? toolInput : undefined;
    const outputs = typeof toolOutput === 'string' ? toolOutput : undefined;
    return inputs || outputs ? { inputs, outputs } : undefined;
  }

  if (spanName.startsWith('retriever.')) {
    const query = attributes['retriever.query'];
    const documents = attributes['retriever.documents'];
    const inputs = typeof query === 'string' ? query : undefined;
    const outputs = typeof documents === 'string' ? documents : undefined;
    return inputs || outputs ? { inputs, outputs } : undefined;
  }

  if (spanName.startsWith('embedding.')) {
    const embInput = attributes['embedding.input'];
    const embeddings = attributes['embedding.embeddings'];
    const inputs = typeof embInput === 'string' ? embInput : undefined;
    const outputs = typeof embeddings === 'string' ? embeddings : undefined;
    return inputs || outputs ? { inputs, outputs } : undefined;
  }

  // 默认策略：inputs / outputs
  const defaultInput = attributes['inputs'];
  const defaultOutput = attributes['outputs'];
  const inputs = typeof defaultInput === 'string' ? defaultInput : undefined;
  const outputs = typeof defaultOutput === 'string' ? defaultOutput : undefined;
  return inputs || outputs ? { inputs, outputs } : undefined;
}
