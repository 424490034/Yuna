// info 用量事件归类共享契约（主进程统计与渲染层看板共用同一口径）

/** 用量事件归类：主轮 / 轮内副调用 / 子代理 / 后台任务 / 本地网关调用 */
export type UsageEventKind = 'turn' | 'step' | 'subagent' | 'background' | 'local-gateway';
