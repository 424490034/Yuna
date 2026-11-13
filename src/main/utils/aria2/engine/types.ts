/**
 * 引擎能力报告
 * 仅描述启动参数可用性，不包含任务或代理敏感信息
 */
export interface EngineCapabilities {
  /** 引擎版本号 */
  version: string;
  /** 编译启用的特性列表 */
  features: string[];
  /** 是否支持 sqlite3 持久化参数 */
  hasSqlitePersistence: boolean;
  /** 是否支持 fork 专属持久化参数 */
  hasForkPersistence: boolean;
  /** 是否支持会话保存间隔参数 */
  hasSaveSessionInterval: boolean;
}

/**
 * 引擎持久化设置
 * 与用户配置键一一对应，供启动参数构建与恢复逻辑复用
 */
export interface EnginePersistenceSettings {
  /** 是否启用 sqlite3 持久化 */
  sqlite3Persistence: boolean;
  /** sqlite3 数据库路径，空字符串表示使用默认路径 */
  sqlite3DbPath: string;
  /** sqlite3 历史记录上限，-1 表示不限制 */
  sqlite3HistoryLimit: number;
  /** 文本会话保存间隔（秒） */
  sessionSaveInterval: number;
}

/**
 * 引擎生命周期状态
 */
export type EngineLifecycleState =
  | 'stopped'
  | 'starting'
  | 'ready'
  | 'restarting'
  | 'failed';

/**
 * 会话条目
 * 用于文本会话身份恢复与启动恢复意图解析
 */
export interface EngineSessionEntry {
  /** 原始资源行 */
  source: string;
  /** 原始选项行（保留缩进） */
  options: string[];
  /** 会话中的 GID */
  gid: string | null;
  /** 磁力链接 info hash */
  infoHash: string | null;
  /** 是否处于暂停状态 */
  paused: boolean;
}
