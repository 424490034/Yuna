/**
 * knowledgeRecallSettingsCore — 知识库主动召回设置与共享类型
 *
 * 职责：召回参数归一、查询门槛，以及召回匹配/格式化/编排共用的最小类型。
 * 不依赖 Electron/数据库/模型，便于单测。
 */
import type { KnowledgeSearchScoreKind } from '../../../nodeServer/types/ai/knowledgeType';

// info 知识库自动召回参数
export interface KnowledgeRecallSettings {
  /** 自动召回最大条数（0 关闭自动召回） */
  autoRecallLimit: number;
  /** 自动召回最低归一相关性 */
  autoRecallMinScore: number;
  /** 自动召回字符预算 */
  recallMaxChars: number;
}

// info 默认召回设置（与设置目录缺省一致）
export const KNOWLEDGE_RECALL_DEFAULTS: Readonly<KnowledgeRecallSettings> = {
  autoRecallLimit: 3,
  autoRecallMinScore: 0.2,
  recallMaxChars: 5000,
};

// info 各项边界常量
const AUTO_RECALL_LIMIT_MIN = 0;
const AUTO_RECALL_LIMIT_MAX = 10;
const AUTO_RECALL_MIN_SCORE_MIN = 0;
const AUTO_RECALL_MIN_SCORE_MAX = 1;
const RECALL_MAX_CHARS_MIN = 500;
const RECALL_MAX_CHARS_MAX = 20000;

// info 查询文本上限（字符）
export const KNOWLEDGE_QUERY_MAX_CHARS = 6000;
// info 挂载库地图字符上限
export const KNOWLEDGE_CATALOG_MAX_CHARS = 6000;
// info 自动召回单条片段预览字符上限
export const KNOWLEDGE_SNIPPET_MAX_CHARS = 600;

// info 自动召回跳过问候语的模式
const GREETING_PATTERN =
  /^(?:你好|您好|嗨|哈喽|hello|hi|hey|谢谢|感谢|ok|okay|好的|在吗)[!！,.，。?？\s]*$/iu;

// info 挂载库条目的最小形状（供匹配与地图格式化）
export interface KnowledgeCatalogMount {
  /** 知识库 ID */
  knowledgeBaseId: number;
  /** 知识库名称 */
  name: string;
  /** 知识库描述（用于路由理解） */
  description: string;
}

// info 库匹配结果
export interface KnowledgeBaseMatch {
  /** 命中的挂载库 */
  mount: KnowledgeCatalogMount;
  /** 匹配得分（越大越相关） */
  score: number;
  /** 命中字段说明 */
  matchedBy: string[];
}

// info 打分候选的最小形状（检索结果需满足）
export interface RecallScoreInput {
  /** 原始检索分 */
  score: number;
  /** 原始分语义 */
  scoreKind: KnowledgeSearchScoreKind;
}

// info 可参与自动召回筛选的候选
export interface AutoRecallCandidate extends RecallScoreInput {
  /** 知识库 ID */
  baseId: number;
  /** 知识项 ID */
  itemId: string;
  /** 片段 ID */
  chunkId: string;
}

// info 归一分数与命中配对结果
export interface ScoredRecallCandidate<T> {
  /** 原始命中 */
  hit: T;
  /** 归一相关性（0–1） */
  normalizedScore: number;
}

// info 自动召回格式化条目
export interface AutoRecallHit {
  /** 知识库 ID */
  baseId: number;
  /** 知识库名称 */
  baseName: string;
  /** 知识项 ID */
  itemId: string;
  /** 知识项名称 */
  itemName: string;
  /** 知识项相对路径 */
  itemPath: string;
  /** 片段 ID */
  chunkId: string;
  /** 归一相关性 */
  normalizedScore: number;
  /** 会话绑定读取句柄 */
  handle: string;
  /** 片段正文预览 */
  snippet: string;
}

// info 读取有限数值设置，缺失或非法返回 undefined
function readFiniteNumber(raw: Record<string, unknown>, key: string): number | undefined {
  const value = raw[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 读取并归一知识库召回设置
 * @param raw IDE 设置根快照（平铺点分键）
 * @returns 归一后的召回参数
 */
export function resolveKnowledgeRecallSettings(
  raw?: Record<string, unknown>,
): KnowledgeRecallSettings {
  const source = raw ?? {};
  const rawLimit = readFiniteNumber(source, 'knowledge.autoRecallLimit');
  const rawMinScore = readFiniteNumber(source, 'knowledge.autoRecallMinScore');
  const rawMaxChars = readFiniteNumber(source, 'knowledge.recallMaxChars');
  // info 条数：整数且限定 0–10
  const autoRecallLimit =
    rawLimit === undefined
      ? KNOWLEDGE_RECALL_DEFAULTS.autoRecallLimit
      : Math.min(AUTO_RECALL_LIMIT_MAX, Math.max(AUTO_RECALL_LIMIT_MIN, Math.floor(rawLimit)));
  // info 最低分：0–1
  const autoRecallMinScore =
    rawMinScore === undefined
      ? KNOWLEDGE_RECALL_DEFAULTS.autoRecallMinScore
      : Math.min(
          AUTO_RECALL_MIN_SCORE_MAX,
          Math.max(AUTO_RECALL_MIN_SCORE_MIN, rawMinScore),
        );
  // info 字符预算：整数且限定 500–20000
  const recallMaxChars =
    rawMaxChars === undefined
      ? KNOWLEDGE_RECALL_DEFAULTS.recallMaxChars
      : Math.min(RECALL_MAX_CHARS_MAX, Math.max(RECALL_MAX_CHARS_MIN, Math.floor(rawMaxChars)));
  return { autoRecallLimit, autoRecallMinScore, recallMaxChars };
}

/**
 * 自动召回查询门槛：空/过短/纯问候跳过
 * @param query 用户查询文本
 * @returns 可召回返回 true
 */
export function shouldAutoRecall(query: string): boolean {
  // info NFKC 归一后小写并去空白
  const normalized = query.normalize('NFKC').trim().toLocaleLowerCase('zh-CN');
  // info 过短查询无检索价值
  if (normalized.length < 2) {
    return false;
  }
  // info 问候语不触发自动召回
  return !GREETING_PATTERN.test(normalized);
}
