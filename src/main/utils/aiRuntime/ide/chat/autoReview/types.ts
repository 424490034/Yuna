/**
 * 自动审批模式记录与客户端可见投影视图的共享类型。
 * 风险等级、用户认可度、逐调用裁决、失败码、持久化记录与视图，
 * 供宿主门与渲染层盾牌标注共用。
 */

/** 审查模型的 route 标识 */
export interface AutoReviewRoute {
  /** 提供商标识 */
  readonly provider: string;
  /** 模型 id */
  readonly model: string;
  /** 推理强度（缺省表示适配器默认值） */
  readonly reasoningEffort?: string | undefined;
}

/** 单个调用的效应严重度（与是否放行无关） */
export type AutoReviewRisk = 'low' | 'medium' | 'high';

/**
 * 单个调用与用户要求的关系：显式要求 / 由用户要求推导 / 被用户或指令禁止 /
 * null 表示未提及或超出范围。
 */
export type AutoReviewUserApproval = 'direct' | 'indirect' | 'forbidden' | null;

/** 审查器对单个调用的裁决结论 */
export type AutoReviewOutcome = 'allow' | 'deny';

/** 审查回复中单个工具调用的引用 */
export interface AutoReviewCallRef {
  /** 工具调用块 id */
  readonly callId: string;
  /** 工具名 */
  readonly name: string;
}

/** 单个调用的裁决（含风险与认可度判定） */
export interface AutoReviewCallVerdict extends AutoReviewCallRef {
  /** 效应严重度 */
  readonly risk: AutoReviewRisk;
  /** 与用户要求的关系 */
  readonly userApproval: AutoReviewUserApproval;
  /** 一句话理由（deny 或 high 风险时必填） */
  readonly rationale?: string | undefined;
  /** 裁决结论 */
  readonly outcome: AutoReviewOutcome;
}

/** 审查器的技术性失败（阻止裁决产生的错误） */
export interface AutoReviewFailure {
  /** 失败码（如 CONTEXT_WINDOW_EXCEEDED / INVALID_VERDICT） */
  readonly code: string;
  /** 面向用户的原因描述（英文，与官方审查请求口径一致） */
  readonly message: string;
}

/** 用户对失败询问的答复；unavailable 表示无人可问 */
export type AutoReviewUserDecision = 'allowed' | 'rejected' | 'cancelled' | 'unavailable';

/**
 * 一次模型回复的持久化审查记录，以助手消息 id 为键。
 * reviewed 携带有效裁决；exempt 表示全部调用安全的免审回复；
 * failed 表示技术性失败；user-decision 是失败询问后用户的答复。
 */
export type AutoReviewRecord =
  | {
      readonly kind: 'reviewed';
      readonly message: string;
      readonly calls: readonly AutoReviewCallVerdict[];
      readonly route: AutoReviewRoute;
      /** 有效裁决消耗的模型请求数：1 + 一次无效回答重试 + 逐次提供商重试 */
      readonly attempts: number;
    }
  | { readonly kind: 'exempt'; readonly message: string; readonly calls: readonly AutoReviewCallRef[] }
  | {
      readonly kind: 'failed';
      readonly message: string;
      readonly calls: readonly AutoReviewCallRef[];
      readonly failure: AutoReviewFailure;
      /** 是否存在可询问的人（审批策略为 never 时为 false） */
      readonly attended: boolean;
    }
  | { readonly kind: 'user-decision'; readonly message: string; readonly decision: AutoReviewUserDecision };

/** 会话中一次被审查 / 免审 / 失败的回复（按日志顺序） */
export interface AutoReviewResponseView {
  /** 记录的会话日志序号 */
  readonly seq: number;
  /** 记录提交时间（Unix 毫秒） */
  readonly time: number;
  /** 被审查的助手消息 id */
  readonly message: string;
  readonly kind: 'reviewed' | 'exempt' | 'failed';
  /** reviewed 为裁决，其余为纯引用 */
  readonly calls: readonly (AutoReviewCallRef | AutoReviewCallVerdict)[];
  readonly route?: AutoReviewRoute | undefined;
  readonly attempts?: number | undefined;
  readonly failure?: AutoReviewFailure | undefined;
  readonly attended?: boolean | undefined;
  /** 失败询问的用户答复（记录后补写） */
  readonly userDecision?: AutoReviewUserDecision | undefined;
}

/** 会话全部自动审批事实的客户端视图 */
export interface AutoReviewView {
  readonly responses: readonly AutoReviewResponseView[];
}

/**
 * 链接到上一次压缩的受信任用户指令摘要记录。
 * compactionId 标识被摘要的主压缩；prevCompactionId 链接前一次压缩（首次为 null）。
 * 被压缩区间没有受信任内容时沿承上一次摘要（attempts: 0，无 route）。
 */
export interface AutoReviewCompactionRecord {
  readonly compactionId: string;
  readonly prevCompactionId: string | null;
  readonly summary: string;
  readonly route?: AutoReviewRoute | undefined;
  /** 产生摘要的模型请求数：0 表示未调用模型直接沿承 */
  readonly attempts: number;
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    /** 一次模型回复的自动审批事实；永不进入主模型转录 */
    'plugin:auto-review/review': AutoReviewRecord;
    /** 受信任用户指令的压缩摘要；永不进入主模型转录 */
    'plugin:auto-review/compaction': AutoReviewCompactionRecord;
  }
}

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    /** 审查模型交换请求的用途标记（按会话划分路由缓存） */
    'auto-review': true;
  }
}
