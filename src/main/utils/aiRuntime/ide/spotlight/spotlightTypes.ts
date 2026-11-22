/**
 * Spotlight 本地辅助排序类型定义：候选、请求、评分明细与结果。
 * 全部为纯数据类型，不包含网络或模型调用能力。
 */

/** 候选项可选本地信号 */
export interface SpotlightCandidateSignals {
  /** 最近修改时间（毫秒时间戳） */
  mtimeMs?: number;
  /** 文件字节大小 */
  sizeBytes?: number;
}

/** Spotlight 候选项 */
export interface SpotlightCandidate {
  /** 稳定标识（排序兜底与去重依据） */
  id: string;
  /** 相对或绝对路径（内部统一按 / 处理） */
  path: string;
  /** 展示名称（缺省取路径 basename） */
  name?: string;
  /** 可选本地信号 */
  signals?: SpotlightCandidateSignals;
}

/** 命中类型 */
export type SpotlightMatchKind = 'exact' | 'prefix' | 'substring' | 'none';

/** 单条评分明细 */
export interface SpotlightScoreBreakdown {
  /** 最佳命中类型 */
  matchKind: SpotlightMatchKind;
  /** 名称命中分 */
  nameScore: number;
  /** 路径命中分 */
  pathScore: number;
  /** basename 命中奖励分 */
  basenameBonus: number;
  /** 路径深度惩罚分（非正数） */
  depthPenalty: number;
  /** 时间新近分 */
  recencyScore: number;
  /** 体积分（越小越高） */
  sizeScore: number;
  /** 总分 */
  total: number;
}

/** 查询意图标签 */
export type SpotlightIntentLabel = 'empty' | 'path' | 'filename' | 'symbol' | 'content';

/** 查询意图（由查询串确定性推导） */
export interface SpotlightIntent {
  /** 意图标签 */
  label: SpotlightIntentLabel;
  /** 去重后的归一化查询词 */
  tokens: string[];
  /** 是否为多词查询 */
  multiWord: boolean;
}

/** 源码片段（真实文件行窗口） */
export interface SpotlightSourcePassage {
  /** 起始行（1 基，含） */
  startLine: number;
  /** 结束行（1 基，含） */
  endLine: number;
  /** 片段文本（统一 LF） */
  text: string;
  /** 命中行号（1 基，升序去重） */
  hitLines: number[];
  /** 是否有行因长度上限被裁剪 */
  clipped: boolean;
}

/** 排序结果条目 */
export interface SpotlightRankedItem {
  /** 原始候选 */
  candidate: SpotlightCandidate;
  /** 评分明细 */
  score: SpotlightScoreBreakdown;
  /** 可选的源码片段（工作区查询整形后附带） */
  passage?: SpotlightSourcePassage;
}

/** Spotlight 生效策略 */
export interface SpotlightPolicy {
  /** 是否启用（默认关闭） */
  enabled: boolean;
  /** 是否仅本地执行（恒为 true） */
  localOnly: boolean;
  /** 单次参与排序的候选上限 */
  maxCandidates: number;
  /** 返回条数上限 */
  maxTopN: number;
}

/** Spotlight 策略覆盖项 */
export interface SpotlightPolicyOverrides {
  /** 是否启用 */
  enabled?: boolean;
  /** 本地限定（不可关闭） */
  localOnly?: boolean;
  /** 候选上限 */
  maxCandidates?: number;
  /** 返回条数上限 */
  maxTopN?: number;
}

/** 排序请求 */
export interface SpotlightRankRequest {
  /** 查询串（空白视为空查询） */
  query: string;
  /** 候选列表 */
  candidates: readonly SpotlightCandidate[];
  /** 策略覆盖（缺省为默认关闭策略） */
  policy?: SpotlightPolicyOverrides;
  /** 当前时间（毫秒；用于可注入的时间信号计算） */
  nowMs?: number;
}

/** 排序结果 */
export interface SpotlightRankResult {
  /** 本次是否启用排序 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 查询意图 */
  intent: SpotlightIntent;
  /** 实际参与排序的候选数量 */
  considered: number;
  /** 命中数量（截断前） */
  matched: number;
  /** 是否因返回上限被截断 */
  truncated: boolean;
  /** 截断后的排序条目 */
  items: SpotlightRankedItem[];
}
