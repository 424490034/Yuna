/**
 * knowledgeWritebackValidateCore — 回写候选字段校验、敏感拒绝与去重键纯函数层
 */
import { createHash } from 'node:crypto';
import type { KnowledgeWritebackAction } from '../../../nodeServer/types/ai/knowledgeType';
import { containsSensitiveContent } from './knowledgeWritebackPolicyCore';

// info 字段长度上限
export const WRITEBACK_TITLE_MAX_CHARS = 100;
export const WRITEBACK_MARKDOWN_MAX_CHARS = 200000;
export const WRITEBACK_OLD_TEXT_MAX_CHARS = 100000;
export const WRITEBACK_REASON_MAX_CHARS = 1000;

// info 校验后的候选
export interface NormalizedExtractionCandidate {
  /** 目标知识库 ID */
  baseId: number;
  /** 动作 */
  action: KnowledgeWritebackAction;
  /** 目标知识项 ID（create 为 null） */
  targetItemId: string | null;
  /** 新建标题（create 必填，其它可空） */
  title: string | null;
  /** 新增/修订正文 */
  markdown: string;
  /** revise 锚点 */
  oldText: string | null;
  /** 提取理由 */
  reason: string;
  /** 置信度 0–1 */
  confidence: number;
}

// info 可写库最小形状（校验 baseId 范围用）
export interface ExtractionBaseRef {
  /** 知识库 ID */
  baseId: number;
}

// info 候选校验结果
export type ValidateCandidateResult =
  | { ok: true; candidate: NormalizedExtractionCandidate }
  | { ok: false; reason: string };

// info 动作合法性
const VALID_ACTIONS: readonly KnowledgeWritebackAction[] = ['create', 'append', 'revise', 'conflict'];

/**
 * 校验并归一单条候选
 * @param raw 模型输出的单条候选
 * @param allowedBases 本轮可写挂载库
 * @returns 校验结果
 */
export function validateExtractionCandidate(
  raw: unknown,
  allowedBases: readonly ExtractionBaseRef[],
): ValidateCandidateResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: '候选不是对象' };
  }
  const record = raw as Record<string, unknown>;
  const baseId = record.baseId;
  if (typeof baseId !== 'number' || !Number.isInteger(baseId)) {
    return { ok: false, reason: '候选缺少合法的 baseId' };
  }
  if (!allowedBases.some((base) => base.baseId === baseId)) {
    return { ok: false, reason: `baseId ${baseId} 不在本轮可写挂载范围` };
  }
  const action = record.action;
  if (typeof action !== 'string' || !VALID_ACTIONS.includes(action as KnowledgeWritebackAction)) {
    return { ok: false, reason: '候选 action 非法' };
  }
  const markdown = typeof record.markdown === 'string' ? record.markdown.trim() : '';
  if (!markdown) {
    return { ok: false, reason: '候选 markdown 不能为空' };
  }
  if (markdown.length > WRITEBACK_MARKDOWN_MAX_CHARS) {
    return { ok: false, reason: `候选 markdown 超过 ${WRITEBACK_MARKDOWN_MAX_CHARS} 字符` };
  }
  const reason = typeof record.reason === 'string' ? record.reason.trim() : '';
  if (!reason || reason.length > WRITEBACK_REASON_MAX_CHARS) {
    return { ok: false, reason: '候选 reason 为空或超长' };
  }
  const confidence = record.confidence;
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return { ok: false, reason: '候选 confidence 必须为 0–1 的数字' };
  }
  // info 标题：create 必填，非 create 可选归一
  const rawTitle = typeof record.title === 'string' ? record.title.trim() : '';
  if (action === 'create' && (!rawTitle || rawTitle.length > WRITEBACK_TITLE_MAX_CHARS)) {
    return { ok: false, reason: `create 候选 title 必须为 1–${WRITEBACK_TITLE_MAX_CHARS} 字符` };
  }
  const title = rawTitle ? rawTitle.slice(0, WRITEBACK_TITLE_MAX_CHARS) : null;
  // info 目标知识项：非 create 必填
  const rawTarget = typeof record.targetItemId === 'string' ? record.targetItemId.trim() : '';
  if (action !== 'create' && !rawTarget) {
    return { ok: false, reason: `${action} 候选缺少 targetItemId` };
  }
  const targetItemId = rawTarget ? rawTarget.slice(0, 300) : null;
  // info 修订锚点：revise 必填且有长度上限
  const rawOldText = typeof record.oldText === 'string' ? record.oldText : '';
  if (action === 'revise' && (!rawOldText.trim() || rawOldText.length > WRITEBACK_OLD_TEXT_MAX_CHARS)) {
    return { ok: false, reason: 'revise 候选缺少合法的 oldText 锚点' };
  }
  const oldText = action === 'revise' ? rawOldText : null;
  // info 敏感内容拒绝（标题/正文/理由任一命中）
  if (containsSensitiveContent(`${rawTitle}\n${markdown}\n${reason}`)) {
    return { ok: false, reason: '敏感内容（凭据/私钥等）拒绝写入知识库' };
  }
  return {
    ok: true,
    candidate: {
      baseId,
      action: action as KnowledgeWritebackAction,
      targetItemId,
      title,
      markdown,
      oldText,
      reason,
      confidence,
    },
  };
}

/**
 * 生成候选稳定去重键（同任务内幂等）
 * @param candidate 已校验候选
 * @returns sha256 十六进制键
 */
export function makeCandidateDedupeKey(candidate: NormalizedExtractionCandidate): string {
  const parts = [
    candidate.baseId,
    candidate.action,
    candidate.targetItemId ?? '',
    (candidate.title ?? '').trim(),
    candidate.markdown.trim(),
    (candidate.oldText ?? '').trim(),
  ];
  return createHash('sha256').update(parts.join('|'), 'utf8').digest('hex');
}
