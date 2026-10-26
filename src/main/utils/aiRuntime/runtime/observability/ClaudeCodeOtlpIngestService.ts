// info Claude Code OTLP 摄取服务
// info 功能：按 trace 配置启停本地 OTLP 接收桥，并把解析出的 span 写入现有 TraceStorageService
import type { Attributes as OtelAttributes, Link } from '@opentelemetry/api';
import type { TimedEvent } from '@opentelemetry/sdk-trace-base';
import { aiLogger } from '../../../logger';
import type { TraceStorageService } from '../../observability/storage/TraceStorageService';
import type {
  Attributes,
  SpanEntity,
} from '../../observability/traceCore/types/config';
import {
  ClaudeCodeOtlpAdapter,
  SPAN_KIND_MAP,
  STATUS_CODE_MAP,
  unixNanoToMillis,
  type ClaudeCodeOtlpLogEvent,
  type ClaudeCodeOtlpParseResult,
  type SpanEntity as OtlpSpanEntity,
} from './ClaudeCodeOtlpAdapter';
import { getClaudeCodeTraceBridgeService } from './ClaudeCodeTraceBridgeService';

// info 当前摄取的 trace 存储（start 时注入）
let storageRef: TraceStorageService | null = null;

// info OTLP 适配器实例
const otlpAdapter = new ClaudeCodeOtlpAdapter();

// info 把未知属性值规整为 OTel 允许的标量（对象/数组序列化为 JSON）
function toAttributeValue(value: unknown): string | number | boolean | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// info 把 OTLP 属性字典转为内部 Attributes
function toAttributes(
  attributes?: Record<string, unknown>,
): Attributes {
  const result: Attributes = {};
  for (const [key, raw] of Object.entries(attributes ?? {})) {
    const value = toAttributeValue(raw);
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

// info 把 OTLP 属性字典转为 OTel SDK 属性（仅标量，满足 TimedEvent/Link 契约）
function toOtelAttributes(
  attributes?: Record<string, unknown>,
): OtelAttributes {
  const result: OtelAttributes = {};
  for (const [key, raw] of Object.entries(attributes ?? {})) {
    const value = toAttributeValue(raw);
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

// info 毫秒时间戳转 OTel HrTime
function millisToHrTime(millis: number): [number, number] {
  const seconds = Math.floor(millis / 1000);
  const nanos = Math.round((millis - seconds * 1000) * 1_000_000);
  return [seconds, nanos];
}

// info OTLP span 事件转 OTel TimedEvent
function toTimedEvent(event: {
  name: string;
  timeUnixNano: string;
  attributes?: Record<string, unknown>;
}): TimedEvent {
  return {
    name: event.name,
    time: millisToHrTime(unixNanoToMillis(event.timeUnixNano)),
    attributes: toOtelAttributes(event.attributes),
  };
}

// info OTLP span 链接转 OTel Link
function toLink(link: {
  traceId: string;
  spanId: string;
  attributes?: Record<string, unknown>;
}): Link {
  return {
    context: {
      traceId: link.traceId,
      spanId: link.spanId,
      traceFlags: 0,
      isRemote: true,
    },
    attributes: toOtelAttributes(link.attributes),
  };
}

// info 把 OTLP span 实体映射为现有 trace 存储的 SpanEntity
export function toObservabilitySpanEntity(span: OtlpSpanEntity): SpanEntity {
  return {
    id: span.spanId,
    name: span.name,
    parentId: span.parentSpanId ?? '',
    traceId: span.traceId,
    status: STATUS_CODE_MAP[span.status.code] ?? 'UNSET',
    kind: SPAN_KIND_MAP[span.kind] ?? String(span.kind),
    attributes: toAttributes(span.attributes),
    isEnd: true,
    events: span.events.map(toTimedEvent),
    startTime: unixNanoToMillis(span.startTimeUnixNano),
    endTime: unixNanoToMillis(span.endTimeUnixNano),
    links: span.links.map(toLink),
  };
}

// info 落库解析结果：span 写入 trace 存储，log 记录诊断日志
function persistOtlpResult(result: ClaudeCodeOtlpParseResult): void {
  if (!storageRef) {
    return;
  }
  for (const span of result.spans) {
    storageRef.saveEntity(toObservabilitySpanEntity(span));
  }
  if (result.spans.length > 0) {
    aiLogger.debug(
      `[OtlpIngest] 已写入 ${result.spans.length} 个 OTLP span`,
    );
  }
  for (const log of result.logs) {
    logOtlpEvent(log);
  }
}

// info OTLP 日志转本地诊断日志
function logOtlpEvent(log: ClaudeCodeOtlpLogEvent): void {
  const body =
    typeof log.body === 'string' ? log.body : JSON.stringify(log.body ?? '');
  aiLogger.debug(`[OtlpIngest] ${log.severityText || 'LOG'}: ${body}`);
}

/**
 * 按 trace 配置启动 OTLP 摄取。
 * trace 偏好已由调用方校验，此处豁免 DEVELOPER_MODE 二次门控。
 */
export async function startClaudeCodeOtlpIngest(
  storage: TraceStorageService,
): Promise<boolean> {
  storageRef = storage;
  const bridge = getClaudeCodeTraceBridgeService();
  if (bridge.isRunning()) {
    return true;
  }

  try {
    // info 启用本机 OTLP 鉴权，避免其他进程伪造 span
    bridge.enableAuth();
    await bridge.start(
      (result) => persistOtlpResult(result),
      { requireDeveloperMode: false },
    );
    if (!bridge.isRunning()) {
      storageRef = null;
      aiLogger.warn('[OtlpIngest] Trace Bridge 未启动，OTLP 摄取不可用');
      return false;
    }
    aiLogger.info(
      `[OtlpIngest] OTLP 摄取已启动，端口 ${bridge.getPort() ?? 'unknown'}`,
    );
    return true;
  } catch (error) {
    storageRef = null;
    aiLogger.warn(
      `[OtlpIngest] OTLP 摄取启动失败: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/** 停止 OTLP 摄取并释放桥接服务。 */
export async function stopClaudeCodeOtlpIngest(): Promise<void> {
  const bridge = getClaudeCodeTraceBridgeService();
  try {
    if (bridge.isRunning()) {
      await bridge.stop();
      aiLogger.info('[OtlpIngest] OTLP 摄取已停止');
    }
  } catch (error) {
    aiLogger.warn(
      `[OtlpIngest] OTLP 摄取停止失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    storageRef = null;
  }
}

/** 查询 OTLP 摄取是否运行中。 */
export function isClaudeCodeOtlpIngestRunning(): boolean {
  return getClaudeCodeTraceBridgeService().isRunning();
}

/** 直接摄取一份 OTLP JSON（桥接服务回调与测试共用）。 */
export function ingestClaudeCodeOtlpPayload(
  payload: string | Buffer,
): ClaudeCodeOtlpParseResult {
  const result = otlpAdapter.parse(payload);
  persistOtlpResult(result);
  return result;
}
