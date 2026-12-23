/**
 * 语音提交触发策略：决定一段转写直接发送、填入草稿还是丢弃。
 *
 * 纯函数、零运行时依赖：渲染层状态机与设置归一化共用同一判定口径，
 * 中文按字计词，避免无空格语种被误判为单词而不提交。
 */

/** 提交策略取值 */
export const STT_SUBMIT_TRIGGER_VALUES = [
  'never',
  'release',
  'release-complete',
  'say-submit',
] as const;

/** 提交策略 */
export type SttSubmitTrigger = (typeof STT_SUBMIT_TRIGGER_VALUES)[number];

/** 默认策略：至少两个词才自动提交，兼顾连续对话与误触保护 */
export const DEFAULT_STT_SUBMIT_TRIGGER: SttSubmitTrigger = 'release';

/** 最短有效录音时长（毫秒） */
export const STT_MIN_UTTERANCE_MS = 300;

/** 最短有效语音能量（RMS，0~1） */
export const STT_MIN_UTTERANCE_RMS = 0.008;

/** 单次判定结果 */
export interface SttSubmitDecision {
  /** 是否直接提交 */
  submit: boolean;
  /** 从文本末尾裁剪的字符数（口令触发时使用） */
  trimTrailing: number;
}

/** 语音段处理结果：提交 / 填入草稿 / 丢弃 */
export type SttUtteranceOutcome = 'submit' | 'insert' | 'discard';

/** 丢弃原因 */
export type SttUtteranceDiscardReason = 'empty' | 'too-short' | 'silent';

/** 语音段判定入参 */
export interface SttUtteranceDecisionInput {
  /** 转写文本 */
  text: string;
  /** 提交策略 */
  trigger: SttSubmitTrigger;
  /** 录音时长（毫秒） */
  durationMs: number;
  /** 录音期间最大能量（RMS，0~1） */
  maxRms: number;
  /** 自定义最短时长（缺省 STT_MIN_UTTERANCE_MS） */
  minDurationMs?: number;
  /** 自定义静音阈值（缺省 STT_MIN_UTTERANCE_RMS） */
  minRms?: number;
}

/** 语音段判定结果 */
export interface SttUtteranceDecision {
  /** 处理结果 */
  outcome: SttUtteranceOutcome;
  /** 处理后的文本（丢弃时为空串） */
  text: string;
  /** 丢弃原因（仅 discard 时有值） */
  reason?: SttUtteranceDiscardReason;
}

/** 中日韩字符（逐字计词） */
const CJK_CHAR_PATTERN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/gu;

/** 句末终止标点 */
const TERMINAL_PUNCTUATION_PATTERN = /[.?!…。？！]\s*$/;

/** 拉丁终止口令（末词包含 submit） */
const LATIN_SUBMIT_PATTERN = /(?:^|\s+)(\S*submit\S*)[.?!…。？！]*\s*$/i;

/** 中文终止口令（末尾为提交/发送） */
const CJK_SUBMIT_PATTERN = /(提交|发送)[.?!…。？！]*\s*$/;

/** 归一化提交策略：非法值回落默认策略 */
export function normalizeSttSubmitTrigger(raw: unknown): SttSubmitTrigger {
  return (STT_SUBMIT_TRIGGER_VALUES as readonly unknown[]).includes(raw)
    ? (raw as SttSubmitTrigger)
    : DEFAULT_STT_SUBMIT_TRIGGER;
}

/** 统计词数：拉丁语按空白分词，中日韩字符逐字计词 */
export function countSttWords(text: string): number {
  const normalized = text.trim();
  if (!normalized) {
    return 0;
  }
  /** 中日韩字符数 */
  const cjkCount = normalized.match(CJK_CHAR_PATTERN)?.length ?? 0;
  /** 去掉中日韩字符后的拉丁片段（保留数字与字母） */
  const latinPart = normalized.replace(CJK_CHAR_PATTERN, ' ');
  const latinCount = latinPart
    .split(/\s+/)
    .filter((token) => /[a-zA-Z0-9]/.test(token)).length;
  return cjkCount + latinCount;
}

/** 计算末尾口令裁剪长度（未命中返回 0） */
function resolveSubmitTrim(text: string): number {
  const latin = LATIN_SUBMIT_PATTERN.exec(text);
  if (latin && latin.index !== undefined) {
    return text.length - latin.index;
  }
  const cjk = CJK_SUBMIT_PATTERN.exec(text);
  if (cjk && cjk.index !== undefined) {
    return text.length - cjk.index;
  }
  return 0;
}

/** 按策略判定是否提交 */
export function evaluateSttSubmitTrigger(input: {
  text: string;
  trigger: SttSubmitTrigger;
}): SttSubmitDecision {
  const trimmed = input.text.trim();
  if (!trimmed) {
    return { submit: false, trimTrailing: 0 };
  }
  if (input.trigger === 'never') {
    return { submit: false, trimTrailing: 0 };
  }
  if (input.trigger === 'release') {
    return { submit: countSttWords(trimmed) >= 2, trimTrailing: 0 };
  }
  if (input.trigger === 'release-complete') {
    return { submit: TERMINAL_PUNCTUATION_PATTERN.test(trimmed), trimTrailing: 0 };
  }
  /** 口令命中后若正文被裁空则不提交，避免空消息 */
  const trimTrailing = resolveSubmitTrim(trimmed);
  if (trimTrailing <= 0 || trimTrailing >= trimmed.length) {
    return { submit: false, trimTrailing: 0 };
  }
  return { submit: true, trimTrailing };
}

/** 综合静音、最短时长与策略，给出一段语音的最终处理结果 */
export function decideSttUtterance(
  input: SttUtteranceDecisionInput,
): SttUtteranceDecision {
  const trimmed = input.text.trim();
  if (!trimmed) {
    return { outcome: 'discard', text: '', reason: 'empty' };
  }
  /** 最短有效时长 */
  const minDurationMs = input.minDurationMs ?? STT_MIN_UTTERANCE_MS;
  if (input.durationMs < minDurationMs) {
    return { outcome: 'discard', text: '', reason: 'too-short' };
  }
  /** 最短有效能量 */
  const minRms = input.minRms ?? STT_MIN_UTTERANCE_RMS;
  if (input.maxRms < minRms) {
    return { outcome: 'discard', text: '', reason: 'silent' };
  }
  const decision = evaluateSttSubmitTrigger({ text: trimmed, trigger: input.trigger });
  /** 裁剪口令后的正文 */
  const text =
    decision.trimTrailing > 0
      ? trimmed.slice(0, trimmed.length - decision.trimTrailing).trim()
      : trimmed;
  if (!text) {
    return { outcome: 'insert', text: trimmed };
  }
  return { outcome: decision.submit ? 'submit' : 'insert', text };
}
