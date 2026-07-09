// info buildTelemetry — 为 AI SDK 请求构建 telemetry 配置
// info 运行时偏好启用 — 用户开启 trace + 有 topicId 时才返回 TelemetrySettings
// info 对齐 cherry-studio runtime/aiSdk/params/buildTelemetry.ts
// info 差异：
// info   - 去掉 RequestScope 依赖，直接接收参数对象
// info   - 用 ElectronControlModel.query(IsTraceEnabled) ?? isDevelopment 替代 app.developer_mode.enabled 判定
// info   - 不依赖 scope.sdkConfig，参数由调用方显式传入
//
// info Y4/Y12 双写路径说明：
// info 本函数返回的 TelemetrySettings.tracer 是 AdapterTracer（patch span.end 路径）
// info 但 AdapterTracer 包装的 inner tracer 来自 trace.getTracer(TRACER_NAME)——全局 NodeTracerProvider
// info 当 NodeTraceService.init 已激活时，同一份 AI SDK span 会被双写：
// info   1. SDK 路径：CacheBatchSpanProcessor.onStart/onEnd → TraceStorageService.createSpan/endSpan
// info   2. Patch 路径：AdapterTracer.instrumentSpan 的 span.end patch → observabilitySinks.writeSpanEntity
// info      → LocalTraceWindowSink.writeSpanEntity → TraceStorageService.saveEntity
// info 双写不会产生重复 span（saveEntity 通过 id 去重走 updateEntity 合并），但有性能开销
// info 关闭 trace 偏好可彻底消除双写（init 跳过 + buildTelemetry 返回 undefined）

import { trace } from '@opentelemetry/api';
import type { TelemetrySettings } from 'ai';

import { aiLogger } from '../../../logger';
import { TRACER_NAME } from '../constants';
import { AdapterTracer } from '../adapters/aiSdk/adapterTracer';
import { isTracePreferenceEnabled } from './tracePreference';

// info buildTelemetry 输入参数
export interface BuildTelemetryParams {
  // info 会话 ID（topicId） — spans 归属的会话
  topicId?: string;
  // info Provider ID（如 'openai'、'anthropic'）
  providerId: string;
  // info 模型 ID
  modelId: string;
  // info 模型显示名（可选，优先于 modelId）
  modelName?: string;
  // info 请求 ID（用于 functionId 标识）
  requestId?: string;
}

// info 构建 telemetry 配置 — 运行时偏好启用
// info 返回 undefined 表示禁用 tracing（调用方应将 undefined 透传给 AI SDK）
// info 启用条件：
// info   1. trace 偏好已启用（用户显式开启或开发环境默认）
// info   2. 有 topicId（spans 需要归属到会话）
export function buildTelemetry(params: BuildTelemetryParams): TelemetrySettings | undefined {
  const { topicId, providerId, modelId, modelName, requestId } = params;

  // info 无 topicId 时不启用 — spans 无归属
  if (!topicId) {
    return undefined;
  }

  // info 偏好未启用时不启用 — 零开销
  if (!isTracePreferenceEnabled()) {
    return undefined;
  }

  // info 模型显示名 — 优先 modelName，回退 modelId
  const effectiveModelName = modelName ?? modelId;

  aiLogger.debug('[buildTelemetry] 启用 telemetry', {
    topicId,
    providerId,
    modelId,
    requestId,
  });

  // info 构造 TelemetrySettings — 包装 AdapterTracer
  // info AdapterTracer patch span.end，让 AI SDK span 自动落盘到 observability sinks
  return {
    isEnabled: true,
    recordInputs: true,
    recordOutputs: true,
    tracer: new AdapterTracer(trace.getTracer(TRACER_NAME), topicId, effectiveModelName),
    // info functionId 标识本次请求 — 仅在有 requestId 时设置
    ...(requestId ? { functionId: `ai-request-${requestId}` } : {}),
    // info metadata 注入到所有 span 的 attributes
    // info 同时包含 camelCase 和 dot.notation 两种 key（适配不同消费者）
    metadata: {
      providerId,
      modelId,
      topicId,
      modelName: effectiveModelName,
      'trace.topicId': topicId,
      'trace.modelName': effectiveModelName,
    },
  };
}
