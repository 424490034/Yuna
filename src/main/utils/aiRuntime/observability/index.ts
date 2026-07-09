// info observability 顶层 barrel — 统一导出对外 API
// info 对齐 cherry-studio observability/index.ts
// info 差异：
// info   - 不导出 ClaudeCodeOtlpAdapter / ClaudeCodeTraceContext（yuan-platform 无 Claude Code 集成）
// info   - 不导出 AiTurnTrace / turnSpanAttributes（TD-003 已删除：yuan-platform 走 AI SDK 原生 telemetry 路径，手动管理 span 路径冗余）
// info   - 新增导出 buildTelemetry / isTracePreferenceEnabled（yuan-platform 独有改进）
// info   - 第三轮同步：新增导出 createHttpTraceFetch（HTTP 请求 span 捕获，含敏感信息脱敏）

// info runtime — 运行时服务
export { getNodeTraceService } from './runtime/NodeTraceService';
export type { NodeTraceService } from './runtime/NodeTraceService';
export { buildTelemetry } from './runtime/buildTelemetry';
export type { BuildTelemetryParams } from './runtime/buildTelemetry';
export { isTracePreferenceEnabled } from './runtime/tracePreference';

// info httpTraceFetch — HTTP 请求 trace 包装器（第三轮同步自 cherry-studio）
export { createHttpTraceFetch } from './httpTraceFetch';
export type { HttpTraceOptions } from './httpTraceFetch';
export { MAX_BODY_BYTES } from './httpTraceFetch';

// info customFetch — Electron net.fetch 包装（第四轮同步自 cherry-studio）
// info AI provider HTTP 调用的底层 fetch，走 Chromium 网络栈复用 session 代理
export { customFetch } from './customFetch';

// info adapters — AI SDK 适配
export { AdapterTracer } from './adapters/aiSdk/adapterTracer';
export { AiSdkSpanAdapter } from './adapters/aiSdk/aiSdkSpanAdapter';
export type { AiSdkSpanData } from './adapters/aiSdk/aiSdkSpanAdapter';

// info sinks — sink 注册中心
export { observabilitySinks } from './sinks/ObservabilitySinkRegistry';
export type { ObservabilitySink, TraceMeta } from './sinks/ObservabilitySink';

// info storage — 持久化
export { TraceStorageService } from './storage/TraceStorageService';
export { LocalTraceWindowSink } from './storage/LocalTraceWindowSink';
export { TraceSpanStore } from './storage/TraceSpanStore';

// info traceCore — OTel 核心扩展
export { convertSpanToSpanEntity } from './traceCore/core/spanConvert';
export type { TraceStore } from './traceCore/core/traceStore';
export type { Attributes, AttributeValue, SpanEntity, TokenUsage } from './traceCore/types/config';

// info constants
export { TRACER_NAME } from './constants';
