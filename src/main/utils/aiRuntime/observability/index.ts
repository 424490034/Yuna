// info observability 顶层 barrel - 统一导出对外 API
// info 差异：
// info   - 不导出 ClaudeCodeOtlpAdapter / ClaudeCodeTraceContext（无 Claude Code 集成）
// info   - 重新启用 AiTurnTrace 导出（聊天 trace 接入需要手动管理 turn span）
// info   - 新增导出 buildTelemetry / isTracePreferenceEnabled（独有改进）
// info   - 第三轮同步：新增导出 createHttpTraceFetch（HTTP 请求 span 捕获，含敏感信息脱敏）

// info AiTurnTrace - 轮次 span 管理（重新启用：聊天 trace 接入需要手动管理 turn span）
export { startAiTurnTrace, startAiChildTurnSpan, deriveRootSpanId } from './core/AiTurnTrace';
export type { AiTurnTraceMeta, AiTurnTraceHandle, AgentRuntimeTraceContext } from './core/AiTurnTrace';

// info runtime — 运行时服务
export { getNodeTraceService } from './runtime/NodeTraceService';
export type { NodeTraceService } from './runtime/NodeTraceService';
export { buildTelemetry } from './runtime/buildTelemetry';
export type { BuildTelemetryParams } from './runtime/buildTelemetry';
export { isTracePreferenceEnabled } from './runtime/tracePreference';

// info httpTraceFetch — HTTP 请求 trace 包装器
export { createHttpTraceFetch } from './httpTraceFetch';
export type { HttpTraceOptions } from './httpTraceFetch';
export { MAX_BODY_BYTES } from './httpTraceFetch';

// info customFetch — Electron net.fetch 包装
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

// info perf watchdog — P95 分位窗口与阈值看门狗（随主进程启动/关闭接入）
export {
  getPerfWatchdog,
  startPerfWatchdog,
  stopPerfWatchdog,
  recordPerfSample,
  recordStartupPerfSample,
  samplePerfRuntimeStats,
  readPerfWatchdogSnapshot,
  subscribePerfWatchdogAlerts,
} from '../perf/perfWatchdogRuntime';
export {
  recordPerfDuration,
  samplePerfSync,
  samplePerfAsync,
} from '../perf/perfSampling';
export { PerfPercentileWindow, computePercentile } from '../perf/perfPercentileWindow';
export type { PerfPercentileSnapshot } from '../perf/perfPercentileWindow';
export {
  buildIndexPerfDimensions,
  buildLspPerfDimensions,
  buildRpcPerfDimensions,
  bucketRootScaleByFileCount,
  bucketRootScaleByRootCount,
  formatDimensionKey,
  normalizeLspOperation,
  normalizeLspServer,
  normalizeRpcIoClass,
  normalizeRpcRouteGroup,
} from '../perf/perfDimensions';
export type {
  LspOperationBucket,
  LspServerBucket,
  PerfSampleDimensions,
  RpcIoClass,
  RpcRouteGroup,
  RootScaleBucket,
} from '../perf/perfDimensions';
export type {
  PerfAlert,
  PerfDimensionSnapshot,
  PerfMetricName,
  PerfMetricSnapshot,
  PerfThresholdEvaluation,
  PerfWatchdogSnapshot,
} from '../perf/perfWatchdogCore';
