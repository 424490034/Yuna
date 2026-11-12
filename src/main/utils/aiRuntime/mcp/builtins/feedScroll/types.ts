// info 内容聚合共享类型（vendor 为 JS，工具层用这些形状收敛返回值）

// info 一条待分享的内容
export interface FeedItem {
  id: string;
  source: string;
  sourceLabel: string;
  kind: string;
  title: string;
  url: string;
  cover?: string;
  author?: string;
  desc?: string;
  extra?: string;
  stats?: Record<string, number | string>;
  tags?: string[];
  at?: number;
}

// info 账本里的浏览记录
export interface FeedRecentItem extends FeedItem {
  at?: number;
}

// info 分享历史
export interface FeedSharedRow {
  id: string;
  title: string;
  url: string;
  source: string;
  sourceLabel?: string;
  at: number;
  comment?: string;
}

// info 定时刷订阅（持久化在 state.watch，并附加 cron/限流信息）
export interface FeedWatchEntry {
  id: string;
  jobId?: string;
  source: string;
  query: string;
  everyMinutes: number;
  enabled: boolean;
  agentId: string;
  updatedAt: number;
  // info 活跃时段（小时，左闭右开；默认 10-23）
  activeFrom?: number;
  activeTo?: number;
  // info 每日最多刷几次（默认 9）
  maxPerDay?: number;
  // info 两次刷之间至少间隔多少分钟（默认 60）
  minGapMinutes?: number;
  // info 当日计数与上次刷的时间（tick 时维护）
  dayKey?: string;
  dayCount?: number;
  lastWakeAt?: number;
  lastSkipReason?: string;
}

// info vendor 账本形状
export interface FeedState {
  version: number;
  seen: Record<string, number>;
  recent: Record<string, FeedRecentItem>;
  shared: FeedSharedRow[];
  taste: Record<string, number>;
  watch: FeedWatchEntry[];
  targets: Record<string, unknown>;
  stats: { dayKey: string; dayCount: number; lastWakeAt: number };
}

// info 封面准备结果
export interface PreparedCover {
  path?: string;
  url?: string;
  bytes?: number;
  note?: string;
}

// info 正文读取块
export interface FeedReadBlock {
  title: string;
  lines: Array<string | number>;
}
