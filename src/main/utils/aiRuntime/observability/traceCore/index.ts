// info traceCore barrel — 仅导出有外部消费的模块
// info Q4 修复：移除死代码 re-export（traceMethod / spanNames / FuncSpanProcessor / EmitterSpanProcessor）
export * from './core/spanConvert'
export * from './core/traceStore'
export * from './exporters/FuncSpanExporter'
export * from './processors/CacheSpanProcessor'
export * from './types/config'
