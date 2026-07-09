import type { Tracer } from '@opentelemetry/api'
import { trace } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import type { SpanProcessor } from '@opentelemetry/sdk-trace-base'
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'

import type { TraceConfig } from '../traceCore/types/config'
import { defaultConfig } from '../traceCore/types/config'

export class NodeTracer {
  private static provider: NodeTracerProvider
  private static defaultTracer: Tracer
  private static spanProcessor: SpanProcessor
  // info Y5 修复：幂等守卫，避免重复 init 导致 provider 泄漏和重复注册全局 propagator
  private static initialized = false

  static init(config?: TraceConfig, spanProcessor?: SpanProcessor) {
    // info 幂等守卫 — 已初始化时直接返回，避免重复创建 provider
    if (this.initialized) return

    if (config) {
      defaultConfig.serviceName = config.serviceName || defaultConfig.serviceName
      defaultConfig.endpoint = config.endpoint || defaultConfig.endpoint
      defaultConfig.headers = config.headers || defaultConfig.headers
      defaultConfig.defaultTracerName = config.defaultTracerName || defaultConfig.defaultTracerName
    }
    this.spanProcessor = spanProcessor || new BatchSpanProcessor(this.getExporter())
    this.provider = new NodeTracerProvider({
      spanProcessors: [this.spanProcessor]
    })
    this.provider.register({
      propagator: new W3CTraceContextPropagator(),
      contextManager: new AsyncLocalStorageContextManager()
    })
    this.defaultTracer = trace.getTracer(config?.defaultTracerName || 'default')
    this.initialized = true
  }

  private static getExporter(config?: TraceConfig) {
    if (config && config.endpoint) {
      return new OTLPTraceExporter({
        url: `${config.endpoint}/v1/traces`,
        headers: config.headers || undefined
      })
    }
    return new ConsoleSpanExporter()
  }

  public static getTracer() {
    return this.defaultTracer
  }

  // info 优雅关闭 OpenTelemetry provider
  // info flush 未写入的 span 并释放 exporter 资源
  // info Y5 修复：shutdown 后重置 initialized 守卫，允许后续重新 init
  static async shutdown() {
    if (this.provider) {
      await this.provider.shutdown()
    }
    this.initialized = false
  }
}
