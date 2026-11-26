/**
 * skillRoutingHintCore — 技能路由提示（RoutingHint）纯函数核心。
 * 长描述压缩为一句路由提示：确定性 preview 占位、合法性校验、缓存键与压缩提示词构建。
 * 无 IO：缓存落盘与模型调用在 skillHintCompressor / 服务层完成。
 */

import { createHash } from 'node:crypto';

/** 缓存键提示词版本前缀（提示词语义变更时递增，使旧缓存整体失效） */
export const HINT_PROMPT_VERSION = 'skill-routing-hint-v1';

/** preview 确定性截断预算（字符数） */
export const HINT_PREVIEW_MAX_CHARS = 100;

/** preview 有效截断下限（短于此的句/词截断丢弃过多内容，改为按预算硬截） */
export const HINT_PREVIEW_MIN_CUT = 40;

/** 压缩结果合法长度上限（字符数；12 词目标由提示词约束，字符预算兜底） */
export const HINT_MAX_CHARS = 160;

/** 失败答案记忆的校验规则版本（校验规则放宽时递增，使旧失败记忆失效重新询问） */
export const HINT_VALIDATION_REVISION = 1;

/** 技能路由提示压缩请求（key 由 buildHintKey 产出；placeholder 为压缩就绪前的确定性占位） */
export interface SkillHintRequest {
  /** 缓存键（sha256，含提示词版本前缀） */
  key: string;
  /** 技能展示名 */
  name: string;
  /** 原始描述 */
  description: string;
  /** 确定性占位（preview 截断结果） */
  placeholder: string;
}

/** 描述空白折叠为单行（frontmatter 值可能含换行/制表符） */
export function normalizeHintDescription(description: string): string {
  return description.replace(/\s+/g, ' ').trim();
}

/** 缓存键：sha256(promptVersion \0 name \0 description)，同输入恒同 key */
export function buildHintKey(name: string, description: string): string {
  return createHash('sha256')
    .update(HINT_PROMPT_VERSION)
    .update('\0')
    .update(name)
    .update('\0')
    .update(description)
    .digest('hex');
}

/** 是否需要压缩：折行归一后超出 preview 预算才值得一次模型调用（短描述原样展示零开销） */
export function shouldCompressHint(description: string): boolean {
  return normalizeHintDescription(description).length > HINT_PREVIEW_MAX_CHARS;
}

/**
 * 确定性路由提示占位（压缩就绪前渲染，同步路径永不等待模型）：
 * 折行→单行；超预算按「完整句尾 → 词边界 → 硬截」取截点，CJK 无空格文本按预算硬截并附省略号。
 */
export function previewSkillHint(description: string): string {
  const text = normalizeHintDescription(description);
  if (text.length <= HINT_PREVIEW_MAX_CHARS) {
    return text;
  }
  const boundary = text.slice(0, HINT_PREVIEW_MAX_CHARS - 1);
  // info 优先完整句尾（.!? 后接空白/结尾），句子过短不采纳（丢字过多）
  const sentence = boundary.match(/^.*?[.!?](?=\s|$)/)?.[0];
  if (sentence && sentence.length >= HINT_PREVIEW_MIN_CUT) {
    return sentence;
  }
  // info 次选词边界（最后一个空格）；无空格的 CJK 文本直接按预算硬截
  const space = boundary.lastIndexOf(' ');
  const cut = space >= HINT_PREVIEW_MIN_CUT ? boundary.slice(0, space).trimEnd() : boundary;
  return `${cut}…`;
}

/** 压缩结果合法性：单行、非空、长度 ≤ 上限 */
export function isValidHint(text: string): boolean {
  const line = text.trim();
  if (!line || /[\r\n]/.test(line) || line.length > HINT_MAX_CHARS) {
    return false;
  }
  return true;
}

/** 失败答案缓存键（key+模型+规则版本命名；同模型对该 key 不再重试，换模型可重新询问） */
export function buildUnusableHintKey(key: string, model: string): string {
  return `${key}:v${HINT_VALIDATION_REVISION}:${model}`;
}

/** 组装压缩请求；无需压缩（折行后 ≤ preview 预算）返回 undefined */
export function buildSkillHintRequest(name: string, description: string): SkillHintRequest | undefined {
  if (!shouldCompressHint(description)) {
    return undefined;
  }
  return {
    key: buildHintKey(name, description),
    name,
    description,
    placeholder: previewSkillHint(description),
  };
}

/**
 * 压缩提示词：压成一句最多 12 个词的路由提示。
 * 「何时不用」仅在防混淆时保留；保留可识别触发词；不复述技能名；输出单行无列表无引号。
 */
export function buildCompressPrompt(name: string, description: string): string {
  return [
    '将技能描述压缩为一条最多 12 个词的路由提示：说明何时使用该技能；何时不使用仅在与易混技能需要区分时保留。保留可识别的触发词。不要复述技能名，也不要推销。输出单行，不使用列表或引号。',
    '',
    `技能名：${name}`,
    `描述：${description}`,
  ].join('\n');
}
