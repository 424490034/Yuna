// info NodeTraceService — 主进程 OTel tracer 初始化服务
// info 运行时偏好激活（用户通过设置页开关，生产构建也可启用）
// info 差异：
// info   - 去掉 DI 装饰器/BaseService/Activatable，改为普通类
// info   - 用 ElectronControlModel.query(IsTraceEnabled) ?? isDevelopment 替代 app.developer_mode.enabled 判定
// info   - 不实现 patchIpcMainHandle（cross-process context propagation 是 P1+）
// info   - traceStorageService 由构造参数注入（阶段6 主进程注入）
//
// info Y4/Y12 双写路径说明：
// info 本服务注册的全局 NodeTracerProvider 被 2 处共享：
// info   1. CacheBatchSpanProcessor（SDK 路径）— 直接调 TraceStorageService.createSpan/endSpan
// info   2. AdapterTracer（patch 路径）— buildTelemetry 用 trace.getTracer(TRACER_NAME) 创建
// info 路径 1+2 当前每次 AI 请求都会双写（AdapterTracer 包装的 span 还会触发 SDK 的 onStart/onEnd）
// info TraceStorageService.saveEntity 通过 span id 去重（updateEntity 合并），不会产生重复 span 记录
// info 但双写带来性能开销（2 次写入合并为 1 条 span）
// info 关闭 trace 偏好（isTracePreferenceEnabled() = false）后 init 跳过，双写自动消失
//
// info Y1 isDevelopment 语义说明：
// info isDevelopment = !app.isPackaged（开发环境 true，生产构建 false）
// info tracePreference.ts 的 isTracePreferenceEnabled() 优先级：
// info   1. ElectronControlModel.query(IsTraceEnabled)（用户显式设置，可能为 true/false）
// info   2. isDevelopment（fallback，store 未初始化或字段为 undefined 时）
// info 这意味着：开发环境默认开启 trace（无需用户操作），生产构建默认关闭（用户需在设置页显式开启）

import { aiLogger } from '../../../logger';
import { TRACER_NAME } from '../constants';
import { FunctionSpanExporter } from '../traceCore/exporters/FuncSpanExporter';
import { CacheBatchSpanProcessor } from '../traceCore/processors/CacheSpanProcessor';
import { NodeTracer } from '../traceNode/nodeTracer';
import type { TraceStorageService } from '../storage/TraceStorageService';
import type { SpanEntity } from '../traceCore/types/config';
import {
  startClaudeCodeOtlpIngest,
  stopClaudeCodeOtlpIngest,
} from '../../runtime/observability/ClaudeCodeOtlpIngestService';
import { isTracePreferenceEnabled } from './tracePreference';

// info NodeTraceService 单例
let nodeTraceServiceInstance: NodeTraceService | null = null;

// info 获取 NodeTraceService 单例
// info 首次调用必须传入 traceStorageService，后续调用可省略
export function getNodeTraceService(traceStorageService?: TraceStorageService): NodeTraceService {
  if (!nodeTraceServiceInstance) {
    if (!traceStorageService) {
      throw new Error('NodeTraceService 首次初始化需要传入 traceStorageService');
    }
    nodeTraceServiceInstance = new NodeTraceService(traceStorageService);
  }
  return nodeTraceServiceInstance;
}

// info 重置 NodeTraceService 单例（用于测试和关闭流程）
export function resetNodeTraceService(): void {
  nodeTraceServiceInstance = null;
}

// info NodeTraceService — 主进程 OTel tracer 初始化与生命周期管理
export class NodeTraceService {
  // info 是否已初始化
  private initialized = false;

  // info 构造函数 — 注入 TraceStorageService 实例
  constructor(private readonly traceStorageService: TraceStorageService) {}

  // info 查询是否已初始化
  isInitialized(): boolean {
    return this.initialized;
  }

  // info 查询指定 topic/trace 下的所有 span 数据（委托 TraceStorageService）
  // info 合并磁盘历史 + 内存实时数据；供 nodeServer handler 调用，避免暴露 storage 实例
  async getSpans(topicId: string, traceId: string): Promise<SpanEntity[]> {
    return this.traceStorageService.getSpans(topicId, traceId);
  }

  // info 清空本地 trace 数据（委托 TraceStorageService）- 内存 store + 磁盘 trace 目录
  // info 供 nodeServer handler 调用，避免暴露 storage 实例
  async cleanLocalData(): Promise<void> {
    await this.traceStorageService.cleanLocalData();
  }

  // info 刷新指定 topic 的 trace span 到磁盘（委托 TraceStorageService）
  // info 供 AgentSessionRuntimeService 在轮次结束时调用，避免暴露 storage 实例
  async flushSpans(topicId: string): Promise<void> {
    await this.traceStorageService.saveSpans(topicId);
  }

  // info 初始化 OTel tracer — 注册 NodeTracerProvider + CacheBatchSpanProcessor
  // info 运行时偏好激活；偏好未启用时调用为 no-op
  // info 幂等 — 重复调用不会重复初始化
  async init(): Promise<void> {
    if (this.initialized) return;

    // info 偏好未启用 — 跳过初始化
    if (!isTracePreferenceEnabled()) {
      aiLogger.info('[NodeTraceService] trace 偏好未启用，跳过 tracer 初始化');
      return;
    }

    // info 激活 TraceStorageService — 接收 span 写入
    this.traceStorageService.setActivated(true);

    // info 创建 exporter — 当前仅日志记录 span 数量
    // info 未来可接入 OTLP exporter 或其他 sink
    const exporter = new FunctionSpanExporter(async (spans) => {
      aiLogger.info(`[NodeTraceService] Span 批次导出: ${spans.length} 个 span`);
    });

    // info 创建 CacheBatchSpanProcessor — 同步写入 TraceStorageService
    // info onStart/onEnd 钩子调用 traceStorageService.createSpan/endSpan
    const processor = new CacheBatchSpanProcessor(exporter, this.traceStorageService);

    // info 初始化 NodeTracer — 注册全局 TracerProvider + ContextManager + Propagator
    NodeTracer.init(
      {
        defaultTracerName: TRACER_NAME,
        serviceName: TRACER_NAME,
      },
      processor,
    );

    // info 按 trace 配置启动 Claude Code OTLP 摄取（写入同一 TraceStorageService）
    await startClaudeCodeOtlpIngest(this.traceStorageService);

    this.initialized = true;
    aiLogger.info('[NodeTraceService] OTel tracer 已初始化（trace 偏好已启用）');
  }

  // info 关闭 tracer — flush 未写入的 span 并释放资源
  // info 应用退出时调用（main.ts before-quit 钩子）
  async shutdown(): Promise<void> {
    if (!this.initialized) return;
    try {
      // info 先停止 OTLP 摄取，避免关闭存储后仍有写入
      await stopClaudeCodeOtlpIngest();
      await NodeTracer.shutdown();
      this.traceStorageService.setActivated(false);
      aiLogger.info('[NodeTraceService] OTel tracer 已关闭');
    } catch (err) {
      aiLogger.warn(
        `[NodeTraceService] 关闭 tracer 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.initialized = false;
    }
  }
}
