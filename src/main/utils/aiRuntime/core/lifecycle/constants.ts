// info 服务生命周期阶段

export enum Phase {
  // info 应用启动前阶段（数据库、配置等基础服务）
  BeforeReady = 'BeforeReady',
  // info 后台阶段（无需等待完成的异步初始化）
  Background = 'Background',
  // info 应用就绪阶段（业务服务）
  WhenReady = 'WhenReady',
}

// info 默认优先级（值越小优先级越高）
export const DEFAULT_PRIORITY = 100;

// info 默认错误处理策略：graceful = 单个服务失败不影响其他服务
export const DEFAULT_ERROR_STRATEGY = 'graceful';