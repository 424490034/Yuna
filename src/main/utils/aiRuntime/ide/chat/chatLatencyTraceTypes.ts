/**
 * chatLatencyTraceTypes — 轮次耗时采集器类型与常量
 *
 * 与 store/collector 分离，保持单文件职责与体量约束。
 */
/** 阶段标签值（仅计数/枚举/时长） */
export type ChatStageTagValue = string | number | boolean;

/** 阶段结束状态 */
export type ChatStageOutcome = 'ok' | 'error' | 'unclosed';

/** 阶段记录 */
export interface ChatStageRecord {
  /** span 名（已带 `chat.latency.` 前缀） */
  name: string;
  /** 轮内步序（多步轮区分实例） */
  step?: number;
  /** 开始时间（毫秒） */
  startedAt: number;
  /** 结束时间（毫秒） */
  endedAt: number;
  /** 耗时（毫秒） */
  durationMs: number;
  /** 结束状态 */
  outcome: ChatStageOutcome;
  /** 脱敏标签 */
  tags: Record<string, ChatStageTagValue>;
}

/** 阶段句柄 */
export interface ChatStageHandle {
  /** span 名 */
  readonly name: string;
  /** 幂等结束：重复调用返回首次记录，不重复写 span */
  end(extra?: Record<string, ChatStageTagValue>): ChatStageRecord | undefined;
  /** 失败结束：outcome='error' + tags.error 摘要（≤200 字符） */
  fail(error: unknown): void;
}

/** 单类缓存计数增量 */
export interface ChatCacheDelta {
  /** 命中次数 */
  hit: number;
  /** 未命中次数 */
  miss: number;
  /** 淘汰次数 */
  evict: number;
  /** 失效次数 */
  invalidate: number;
  /** 跳过次数 */
  skip: number;
}

/** 四类缓存计数增量 */
export interface ChatTurnCacheDelta {
  /** 估算缓存 */
  tokenizer: ChatCacheDelta;
  /** 消息估算缓存 */
  message: ChatCacheDelta;
  /** 稳定前缀缓存 */
  stablePrefix: ChatCacheDelta;
  /** read_file 文本缓存 */
  readFile: ChatCacheDelta;
}

/** 轮次用量（provider 口径） */
export interface ChatTurnUsageSummary {
  /** 输入 token 数 */
  inputTokens: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 缓存读 token 数 */
  cacheReadTokens: number;
  /** 缓存写 token 数 */
  cacheWriteTokens: number;
  /** 缓存命中率（cacheRead/input，input 为 0 时 null） */
  hitRate: number | null;
}

/** 轮次汇总 */
export interface ChatTurnLatencySummary {
  /** 会话 id */
  threadId: string;
  /** 轮 id */
  turnId: string;
  /** 模型 id */
  modelId: string;
  /** 厂商标识 */
  vendorId?: string;
  /** 是否命中采样 */
  sampled: boolean;
  /** 轮开始时间（毫秒） */
  startedAt: number;
  /** 轮结束时间（毫秒） */
  endedAt: number;
  /** 轮总耗时（毫秒） */
  durationMs: number;
  /** 首个可见文本 token 延迟（毫秒） */
  ttftMs: number | null;
  /** 流式阶段耗时（毫秒） */
  streamMs: number | null;
  /** 文本增量包数（非 token 数） */
  streamDeltas: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 输出吞吐（token/秒） */
  tokensPerSecond: number | null;
  /** 阶段记录（按 startedAt 升序，含 unclosed） */
  stages: ChatStageRecord[];
  /** 四类缓存计数增量 */
  cache: ChatTurnCacheDelta;
  /** 用量（provider 口径） */
  usage?: ChatTurnUsageSummary;
  /** 是否存在前缀缓存读取，供 TTFT 分组 */
  cacheHit: boolean;
  /** 轮次结局 */
  outcome: 'completed' | 'failed' | 'aborted';
}

/** 轮次用量输入 */
export interface ChatTurnUsageInput {
  /** 输入 token 数 */
  inputTokens: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 缓存读 token 数 */
  cacheReadTokens: number;
  /** 缓存写 token 数 */
  cacheWriteTokens?: number;
}

/** 采集器收尾输入 */
export interface ChatTurnFinishInput {
  /** 轮次结局 */
  outcome: 'completed' | 'failed' | 'aborted';
  /** 用量（provider 口径） */
  usage?: ChatTurnUsageInput;
  /** 输出 token 数（usage 缺失时的兜底口径） */
  outputTokens: number;
  /** 流式阶段耗时（毫秒），缺省按 stream 阶段记录推导 */
  streamMs?: number;
}

/** 单轮采集器 */
export interface TurnLatencyCollector {
  /** 轮 id */
  readonly turnId: string;
  /** 开阶段 span：内部 beginRuntimeSpan(`chat.latency.${name}`)，永不抛 */
  stage(name: string, tags?: Record<string, ChatStageTagValue>): ChatStageHandle;
  /** 同步包裹（异常仍向上抛，只补 outcome） */
  wrap<T>(name: string, fn: () => T, tags?: Record<string, ChatStageTagValue>): T;
  /** 异步包裹（异常仍向上抛，只补 outcome） */
  wrapAsync<T>(
    name: string,
    fn: () => Promise<T>,
    tags?: Record<string, ChatStageTagValue>,
  ): Promise<T>;
  /** 缓存快照打点：记录轮首 delta 基线（读内存计数器，零 IO） */
  markCacheBaseline(): void;
  /** 记录 TTFT（仅首个 text-delta 生效） */
  markFirstToken(kind: 'text-delta' | 'tool-call' | 'think' | 'error'): void;
  /** 流式增量计数（每个 text-delta +1） */
  countDelta(): void;
  /** 收尾：发 `chat.turn.latency` 并写入 per-thread 最近 20 轮环形缓存（幂等） */
  finish(input: ChatTurnFinishInput): ChatTurnLatencySummary | null;
}

/** 采集器构造输入 */
export interface CreateTurnLatencyCollectorInput {
  /** 会话 id */
  threadId: string;
  /** 模型 id */
  modelId: string;
  /** 厂商标识 */
  vendorId?: string;
  /** 时钟（毫秒，可注入） */
  now?: () => number;
  /** 随机源（采样判定，可注入） */
  random?: () => number;
}

/** span 名前缀，避免与既有 chat.turn/chat.step 冲突 */
export const CHAT_LATENCY_SPAN_PREFIX = 'chat.latency.';
/** 轮次汇总事件名 */
export const CHAT_TURN_LATENCY_EVENT = 'chat.turn.latency';
/** 开启开关环境变量名 */
export const CHAT_LATENCY_TRACE_ENV = 'YUNA_CHAT_LATENCY_TRACE';
/** 采样率环境变量名 */
export const CHAT_LATENCY_SAMPLE_ENV = 'YUNA_CHAT_LATENCY_SAMPLE';
/** 每会话保留轮次上限 */
export const CHAT_LATENCY_RECENT_LIMIT = 20;
/** 错误摘要上限（字符） */
export const CHAT_LATENCY_ERROR_MAX_CHARS = 200;
