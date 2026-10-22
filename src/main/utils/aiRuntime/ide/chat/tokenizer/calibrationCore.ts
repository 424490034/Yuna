/**
 * 本仓校准层（唯一自建部分）
 *
 * 职责：用 provider 报告的真实 usage 在线标定「字符 → token」的换算系数，
 * 修正社区近似表的系统性偏差（近似层在恶劣语料上误差可达 40%+，
 * 代码/结构化文本这类主流负载误差中位约 5.7%）。
 *
 * 三项口径：
 * - 字符 → token 系数（按 `modelId` 分桶，吸收不同代际 tokenizer 的差异）
 * - 消息框架常数（每条消息的固定开销，与模板强相关）
 * - 锚点增量估算（有 provider 锚点时只对尾段做本地估算）
 *
 * 冷启动约束：无样本时系数取 1.0（不加放大），保证「不高估」。
 */
import type { TokenMeterLevel } from './tokenizerTypes';

/** 校准桶（按模型 id 分桶） */
export interface CalibrationBucket {
  /** 模型 id */
  modelId: string;
  /** 字符 → token 系数（1.0 表示 4 字符 ≈ 1 token 的基准口径） */
  charsPerToken: number;
  /** 消息框架常数（每条消息的固定 token 开销） */
  messageFrameTokens: number;
  /** 已采集样本数 */
  samples: number;
  /** 最近更新时间（毫秒） */
  updatedAt: number;
}

/** 校准样本 */
export interface CalibrationSample {
  /** 模型 id */
  modelId: string;
  /** 本地估算 token */
  estimatedTokens: number;
  /** provider 实测 token */
  measuredTokens: number;
  /** 消息条数 */
  messageCount?: number;
}

/** 基准口径：4 字符 ≈ 1 token */
const BASE_CHARS_PER_TOKEN = 4;

/** 系数允许的调整区间（防止个别异常样本把系数拉飞） */
const MIN_CHARS_PER_TOKEN = 2;
const MAX_CHARS_PER_TOKEN = 8;

/** 系数平滑系数（新样本权重） */
const SAMPLE_WEIGHT = 0.3;

/** 消息框架常数默认值（每条消息约 16 token，与既有预算口径一致） */
const DEFAULT_MESSAGE_FRAME_TOKENS = 16;

/** 校准桶注册表 */
const buckets = new Map<string, CalibrationBucket>();

/** 构造初始桶 */
function createBucket(modelId: string): CalibrationBucket {
  return {
    modelId,
    charsPerToken: BASE_CHARS_PER_TOKEN,
    messageFrameTokens: DEFAULT_MESSAGE_FRAME_TOKENS,
    samples: 0,
    updatedAt: 0,
  };
}

/**
 * 采集一条校准样本
 *
 * 样本非法（估算或实测非正）时忽略；系数按指数平滑更新并夹在允许区间内。
 *
 * @param sample 校准样本
 */
export function recordCalibrationSample(sample: CalibrationSample): void {
  const modelId = sample.modelId.trim();
  if (!modelId) {
    return;
  }
  if (!Number.isFinite(sample.estimatedTokens) || sample.estimatedTokens <= 0) {
    return;
  }
  if (!Number.isFinite(sample.measuredTokens) || sample.measuredTokens <= 0) {
    return;
  }
  const bucket = buckets.get(modelId) ?? createBucket(modelId);
  // info 实测/估算 比值越大说明本地低估越多 → 每 token 对应更多字符
  const ratio = sample.measuredTokens / sample.estimatedTokens;
  const observed = clamp(BASE_CHARS_PER_TOKEN / ratio, MIN_CHARS_PER_TOKEN, MAX_CHARS_PER_TOKEN);
  bucket.charsPerToken = bucket.samples === 0
    ? observed
    : bucket.charsPerToken * (1 - SAMPLE_WEIGHT) + observed * SAMPLE_WEIGHT;
  bucket.samples += 1;
  bucket.updatedAt = Date.now();
  buckets.set(modelId, bucket);
}

/** 数值夹取 */
function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * 读取校准桶（无样本时返回默认值桶，不落库）
 *
 * @param modelId 模型 id
 * @returns 校准桶快照
 */
export function resolveCalibrationBucket(modelId: string): CalibrationBucket {
  const bucket = buckets.get(modelId);
  if (bucket) {
    return { ...bucket };
  }
  return createBucket(modelId);
}

/**
 * 解析校准系数（无样本时为 1.0）
 *
 * @param modelId 模型 id
 * @returns 系数（≥0）
 */
export function resolveCalibrationFactor(modelId: string): number {
  const bucket = resolveCalibrationBucket(modelId);
  if (bucket.samples === 0) {
    return 1;
  }
  return BASE_CHARS_PER_TOKEN / bucket.charsPerToken;
}

/**
 * 校准层估算（字符级口径 + 校准系数 + 消息框架常数）
 *
 * @param texts 文本片段
 * @param modelId 模型 id
 * @param messageCount 消息条数（用于框架常数）
 * @returns 估算 token 数
 */
export function estimateCalibratedTokens(
  texts: readonly string[],
  modelId: string,
  messageCount = 0,
): number {
  const bucket = resolveCalibrationBucket(modelId);
  let chars = 0;
  for (const text of texts) {
    chars += text.length;
  }
  const content = chars / bucket.charsPerToken;
  const frame = Math.max(0, messageCount) * bucket.messageFrameTokens;
  return Math.max(0, Math.ceil(content + frame));
}

/**
 * 锚点增量估算（锚定段用 provider 实测，尾段用本地估算）
 *
 * 误差目标：锚定段 ≤2%（锚点为 provider 实测值，尾段占比越小误差越低）。
 *
 * @param anchorTokens 锚点实测 token
 * @param tailTexts 锚点之后的文本片段
 * @param modelId 模型 id
 * @param messageCount 尾段消息条数
 * @returns 估算 token 数
 */
export function estimateAnchoredTokens(
  anchorTokens: number,
  tailTexts: readonly string[],
  modelId: string,
  messageCount = 0,
): number {
  const safeAnchor = Number.isFinite(anchorTokens) && anchorTokens > 0 ? anchorTokens : 0;
  return safeAnchor + estimateCalibratedTokens(tailTexts, modelId, messageCount);
}

/** 校准层对应的计量层级 */
export const CALIBRATION_LEVEL: TokenMeterLevel = 'calibrated';

/** 清空校准桶（测试与配置重置用） */
export function resetCalibrationBuckets(): void {
  buckets.clear();
}
