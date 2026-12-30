// info 回写审核展示用状态、动作文案与时间格式
import type {
  KnowledgeWritebackAction,
  KnowledgeWritebackCandidateStatus,
} from '../../../../apis/knowledgeWriteback';

/** 候选状态文案 */
export const STATUS_LABEL: Record<KnowledgeWritebackCandidateStatus, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已拒绝',
};

/** 候选动作文案 */
export const ACTION_LABEL: Record<KnowledgeWritebackAction, string> = {
  create: '新建文档',
  append: '追加内容',
  revise: '修订原文',
  conflict: '冲突待处理',
};

/**
 * 将时间戳格式化为本地时间文本。
 * @param value 毫秒时间戳，缺省为 0
 */
export function formatTime(value: number): string {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}
