// info traceCore barrel — 仅导出有外部消费的模块
// info Q4 修复：移除死代码 re-export（traceMethod / spanNames / FuncSpanProcessor / EmitterSpanProcessor）
// info 这些模块从 cherry-studio 移植但本迭代无业务消费，违反 YAGNI；如未来需要可重新引入
export * from './core/spanConvert'
export * from './core/traceStore'
export * from './exporters/FuncSpanExporter'
export * from './processors/CacheSpanProcessor'
export * from './types/config'
