/**
 * 计量层公共契约
 *
 * 五级计量路由（与设计文档 §1.1 选型表一一对应）：
 * - `local-exact`：OpenAI 族本地精确（gpt-tokenizer 自带词表，零网络）
 * - `local-hf-exact`：国产四族本地精确（HuggingFace 官方 tokenizer.json）
 * - `official-api`：Claude 族官方 count_tokens 端点（按需联网）
 * - `local-approx`：本地近似（社区逆向表 + 字节修正，零网络兜底）
 * - `calibrated`：本仓校准层（provider usage 在线标定，唯一自建部分）
 *
 * 降级方向恒为「精确 → 近似 → 校准」，任何一级不可用都不得阻断会话。
 */

/** 计量层级 */
export type TokenMeterLevel =
  | 'local-exact'
  | 'local-hf-exact'
  | 'official-api'
  | 'local-approx'
  | 'calibrated';

/** 编码族 */
export type TokenizerFamily =
  | 'openai'
  | 'anthropic'
  | 'qwen'
  | 'deepseek'
  | 'kimi'
  | 'glm'
  | 'minimax'
  | 'unknown';

/** 计量层级优先级（数值越大越精确；用于路由与降级判定） */
export const TOKEN_METER_LEVEL_PRECEDENCE: Record<TokenMeterLevel, number> = {
  'calibrated': 1,
  'local-approx': 2,
  'official-api': 3,
  'local-hf-exact': 4,
  'local-exact': 5,
};

/** 计数上下文 */
export interface TokenCountContext {
  /** 目标模型 id（决定编码族与词表） */
  modelId: string;
  /** 厂商 id（缺省时按模型 id 推断） */
  vendorId?: string;
  /** 允许的最低层级（调用方可要求不低于该层级，达不到则返回降级结论） */
  minLevel?: TokenMeterLevel;
}

/** 计数结果 */
export interface TokenCountOutcome {
  /** token 总数 */
  tokens: number;
  /** 实际生效层级 */
  level: TokenMeterLevel;
  /** 是否精确（false 表示近似或校准值） */
  exact: boolean;
  /** 计数来源后端标识（上界模式为 byte-upperbound；用于来源可观测） */
  source?: string;
  /** 降级原因（未降级时缺省） */
  degradeReason?: string;
}

/** 计数后端契约 */
export interface TokenCounterBackend {
  /** 后端标识（用于可观测与降级记账） */
  readonly id: string;
  /** 该后端可处理的族 */
  readonly families: readonly TokenizerFamily[];
  /** 该后端对应的计量层级 */
  readonly level: TokenMeterLevel;
  /** 是否可用（词表 / 原生模块 / 凭据就绪） */
  isAvailable(context?: TokenCountContext): boolean;
  /** 不可用时的具体原因（缺省时由门面记为 backend-unavailable） */
  describeUnavailable?(context?: TokenCountContext): string | undefined;
  /** 计数实现（不可用时抛错，由门面统一降级） */
  count(texts: readonly string[], context: TokenCountContext): number;
}

/** 降级原因标识 */
export const TokenDegradeReason = {
  /** 后端不可用（缺词表 / 原生模块未就绪 / 缺凭据） */
  BackendUnavailable: 'backend-unavailable',
  /** 计数过程抛错 */
  BackendError: 'backend-error',
  /** 官方端点超时 */
  OfficialApiTimeout: 'official-api-timeout',
  /** 官方端点返回错误 */
  OfficialApiError: 'official-api-error',
  /** 未知编码族 */
  UnknownFamily: 'unknown-family',
  /** 调用方要求的层级无法满足 */
  LevelNotReachable: 'level-not-reachable',
  /** 词表 SHA 未登记（表未经验证，拒绝按精确计数） */
  TableUnverified: 'table-unverified',
  /** 词表 SHA 校验失败（表内容与登记摘要不符） */
  ShaMismatch: 'sha-mismatch',
  /** 目录按版本声明词表但本地未提供版本级表（仅族级可用） */
  FamilyLevel: 'family-level',
} as const;
