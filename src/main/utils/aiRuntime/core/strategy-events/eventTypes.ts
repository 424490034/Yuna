/**
 * 策略事件清单：观测事件（Phase 1）与决策事件（Phase 2）的类型常量与 payload
 *
 * 口径：
 * - 事件类型与字段结构与设计稿 §4/§5 清单一一对应；
 * - 字段值域取机制层真实类型（预热模式/思考档位/续跑原因以本仓实现为准）；
 * - 观测 payload 为只读快照，决策 data 为机制层默认决策。
 */

/** 预热相位（机制层双相位：请求进行中 / 空闲） */
export type WarmPhase = 'streaming' | 'idle';

/** 预热模式（机制层三态配置值域） */
export type StrategyCacheWarmingMode = 'off' | 'streaming' | 'idle';

/** 思考档位（机制层 IdeThinkingLevel 值域） */
export type StrategyThinkingLevel = 'auto' | 'off' | 'low' | 'medium' | 'high' | 'max';

/** 续跑原因（机制层 ContinuationReason 值域） */
export type StrategyContinuationReason =
  | 'empty-stop'
  | 'budget'
  | 'inline-edit'
  | 'unexpected-stop'
  | 'unfinished-todo';

// ── 观测事件类型常量（Phase 1，fire-and-forget） ─────────────────────────────

/** 观测：轮次开始 */
export const STRATEGY_OBSERVE_TURN_STARTED = 'turn_started';
/** 观测：轮次结束（含成本） */
export const STRATEGY_OBSERVE_TURN_FINISHED = 'turn_finished';
/** 观测：损坏工具事件抢救轮 */
export const STRATEGY_OBSERVE_SALVAGE_ROUND = 'salvage_round';
/** 观测：预热调度 */
export const STRATEGY_OBSERVE_WARM_SCHEDULE = 'warm_schedule';
/** 观测：预热命中 */
export const STRATEGY_OBSERVE_WARM_HIT = 'warm_hit';
/** 观测：预热未命中 */
export const STRATEGY_OBSERVE_WARM_MISS = 'warm_miss';
/** 观测：预热中止 */
export const STRATEGY_OBSERVE_WARM_ABORT = 'warm_abort';
/** 观测：错误分类结果流 */
export const STRATEGY_OBSERVE_ERROR_CLASSIFIED = 'error_classified';
/** 观测：前缀缓存未命中 */
export const STRATEGY_OBSERVE_PREFIX_MISS = 'prefix_miss';
/** 观测：通用续跑轮 */
export const STRATEGY_OBSERVE_CONTINUATION_ROUND = 'continuation_round';
/** 观测：auto-thinking 分类结果流 */
export const STRATEGY_OBSERVE_DIFFICULTY_CLASSIFIED = 'difficulty_classified';
/** 观测：压缩触发评估流 */
export const STRATEGY_OBSERVE_COMPACTION_EVALUATED = 'compaction_evaluated';

/** 观测事件类型清单（与设计稿 §4 对应，共 12 个独立类型） */
export const STRATEGY_OBSERVE_EVENT_TYPES = [
  STRATEGY_OBSERVE_TURN_STARTED,
  STRATEGY_OBSERVE_TURN_FINISHED,
  STRATEGY_OBSERVE_SALVAGE_ROUND,
  STRATEGY_OBSERVE_WARM_SCHEDULE,
  STRATEGY_OBSERVE_WARM_HIT,
  STRATEGY_OBSERVE_WARM_MISS,
  STRATEGY_OBSERVE_WARM_ABORT,
  STRATEGY_OBSERVE_ERROR_CLASSIFIED,
  STRATEGY_OBSERVE_PREFIX_MISS,
  STRATEGY_OBSERVE_CONTINUATION_ROUND,
  STRATEGY_OBSERVE_DIFFICULTY_CLASSIFIED,
  STRATEGY_OBSERVE_COMPACTION_EVALUATED,
] as const;

/** 观测事件类型（清单字面量联合） */
export type StrategyObserveEventType = (typeof STRATEGY_OBSERVE_EVENT_TYPES)[number];

// ── 观测事件 payload ─────────────────────────────────────────────────────────

/** 轮次用量快照（观测侧只读） */
export interface StrategyTurnUsage {
  /** 输入 token 数 */
  inputTokens: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 总 token 数 */
  totalTokens: number;
  /** 缓存读 token 数（端点未上报时缺省） */
  cacheReadTokens?: number;
  /** 缓存写 token 数（端点未上报时缺省） */
  cacheWriteTokens?: number;
}

/** turn_started payload：轮次开始 */
export interface TurnStartedPayload {
  /** 本轮 assistant 消息标识 */
  messageId: string;
  /** 模型标识 */
  model: string;
  /** provider 标识 */
  provider: string;
}

/** turn_finished payload：轮次结束（含成本） */
export interface TurnFinishedPayload {
  /** 本轮总耗时（毫秒） */
  durationMs: number;
  /** 本轮用量快照 */
  usage: StrategyTurnUsage;
  /** 本轮成本（美元） */
  costUsd: number;
  /** 结束原因（stop/tool-calls/error 等） */
  finishReason: string;
}

/** salvage_round payload：损坏工具事件抢救轮 */
export interface SalvageRoundPayload {
  /** 抢救轮序号（从 0 起） */
  roundIndex: number;
  /** 本轮采取的抢救动作 */
  action: string;
  /** 损坏数据年龄（毫秒） */
  ageMs: number;
  /** 损坏数据字节上限 */
  maxBytes: number;
  /** 附带错误说明（无则缺省） */
  error?: string;
}

/** warm_schedule / warm_hit / warm_miss / warm_abort 共用 payload */
export interface WarmPhasePayload {
  /** 预热相位（请求进行中 / 空闲） */
  phase: WarmPhase;
  /** 预热请求的提示词 token 数 */
  promptTokens: number;
  /** 预热请求成本（美元） */
  costUsd: number;
  /** 调度/中止原因（无则缺省） */
  reason?: string;
}

/** error_classified payload：错误分类结果流 */
export interface ErrorClassifiedPayload {
  /** 分类发生相位（流中/收口等） */
  phase: string;
  /** 分类得出的处置动作 */
  action: string;
  /** 是否可重试 */
  retryable: boolean;
  /** 输出是否被截断 */
  truncated: boolean;
  /** 传输通道标识 */
  transport: string;
  /** 是否已触发续跑（错误分支收口标记） */
  cont: boolean;
  /** 分类原因说明 */
  reason: string;
}

/** prefix_miss payload：前缀缓存未命中观测 */
export interface PrefixMissPayload {
  /** 前缀指纹 */
  fingerprint: string;
  /** 缓存读 token 数（0 = 全量重写） */
  cacheReadTokens: number;
  /** 模型标识 */
  model: string;
  /** provider 标识 */
  provider: string;
}

/** continuation_round payload：通用续跑轮取证 */
export interface ContinuationRoundPayload {
  /** 本轮命中的续跑原因集合 */
  reasons: StrategyContinuationReason[];
  /** 已自动续跑轮数 */
  round: number;
  /** 续跑预算剩余（毫秒） */
  remainingMs: number;
}

/** difficulty_classified payload：auto-thinking 分类结果流 */
export interface DifficultyClassifiedPayload {
  /** 分类器原始输出文本 */
  raw: string;
  /** 判定档位 */
  level: StrategyThinkingLevel;
  /** 分类耗时（毫秒） */
  latencyMs: number;
  /** 是否走了兜底档位（含恒判兜底等病态路径） */
  fallbackUsed: boolean;
}

/** compaction_evaluated payload：压缩触发评估流 */
export interface CompactionEvaluatedPayload {
  /** 当前 token 占窗口比例 */
  tokenRatio: number;
  /** 是否会触发压缩 */
  wouldTrigger: boolean;
  /** 评估原因集合 */
  reasons: string[];
}

// ── 决策事件类型常量（Phase 2，可覆盖默认决策） ─────────────────────────────

/** 决策：缓存预热（A1，挂载 cacheWarmerCore getMode 入口） */
export const STRATEGY_DECISION_CACHE_WARMING = 'cache_warming_decision';
/** 决策：auto-thinking 档位（A2，挂载 difficulty 档位映射前） */
export const STRATEGY_DECISION_DIFFICULTY = 'difficulty_classified_decision';
/** 决策：轮末通用续跑（A3，挂载续跑预算检查处） */
export const STRATEGY_DECISION_CONTINUATION = 'continuation_decision';
/** 决策：错误分类动作（A4，挂载错误分类后动作执行前） */
export const STRATEGY_DECISION_ERROR_CLASSIFICATION = 'error_classification_decision';
/** 决策：压缩触发（A5，挂载阈值判定产出后） */
export const STRATEGY_DECISION_COMPACTION = 'compaction_decision';

/** 决策事件类型清单（与设计稿 §5 对应，共 5 个） */
export const STRATEGY_DECISION_EVENT_TYPES = [
  STRATEGY_DECISION_CACHE_WARMING,
  STRATEGY_DECISION_DIFFICULTY,
  STRATEGY_DECISION_CONTINUATION,
  STRATEGY_DECISION_ERROR_CLASSIFICATION,
  STRATEGY_DECISION_COMPACTION,
] as const;

/** 决策事件类型（清单字面量联合） */
export type StrategyDecisionEventType = (typeof STRATEGY_DECISION_EVENT_TYPES)[number];

// ── 决策事件 data（机制层默认决策） ─────────────────────────────────────────

/** cache_warming_decision 默认决策（A1：订阅者可覆盖 shouldWarm） */
export interface CacheWarmingDecisionData {
  /** 当前预热模式（机制层三态配置） */
  mode: StrategyCacheWarmingMode;
  /** 是否执行本轮预热 */
  shouldWarm: boolean;
  /** 决策原因说明 */
  reason: string;
}

/** difficulty_classified_decision 默认决策（A2：订阅者可覆盖 level） */
export interface DifficultyDecisionData {
  /** 判定档位（机制层思考档位值域） */
  level: StrategyThinkingLevel;
  /** 分类器原始输出文本 */
  raw: string;
  /** 是否走了兜底档位 */
  fallbackUsed: boolean;
}

/** continuation_decision 默认决策（A3：订阅者可覆盖 shouldContinue 合规否决） */
export interface ContinuationDecisionData {
  /** 是否继续自动续跑 */
  shouldContinue: boolean;
  /** 续跑原因集合 */
  reasons: StrategyContinuationReason[];
  /** 已自动续跑轮数 */
  round: number;
  /** 续跑预算剩余（毫秒） */
  remainingMs: number;
}

/** error_classification_decision 默认决策（A4：订阅者可覆盖 action） */
export interface ErrorClassificationDecisionData {
  /** 处置动作（中止/继续/丢弃工具事件） */
  action: 'abort' | 'continue' | 'drop-tool';
  /** 是否可重试 */
  retryable: boolean;
  /** 输出是否被截断 */
  truncated: boolean;
}

/** compaction_decision 默认决策（A5：订阅者可覆盖 shouldCompact） */
export interface CompactionDecisionData {
  /** 是否执行压缩 */
  shouldCompact: boolean;
  /** 当前 token 占窗口比例 */
  tokenRatio: number;
  /** 触发原因集合 */
  reasons: string[];
}
