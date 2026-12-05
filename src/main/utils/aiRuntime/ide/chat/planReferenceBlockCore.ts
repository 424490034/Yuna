/**
 * planReferenceBlockCore — 已批准计划参考段的渲染纯核心（无 IO）。
 *
 * 非执行轮（无内联计划载荷）时，向系统提示注入一段轻量参考：存在已批准计划，
 * 继续执行、勿重复规划/申请批准，并提供标题与计划文件路径（需要时读取）。
 */

import type { ApprovedPlanReference } from './planApprovalCore';

/**
 * 渲染已批准计划参考段；无路径且无标题时返回空串。
 * @param reference 已批准计划参考
 */
export function buildApprovedPlanReferenceBlock(
  reference: ApprovedPlanReference | null,
): string {
  if (!reference || (!reference.path && !reference.title)) {
    return '';
  }
  const lines = [
    '<plan-reference>',
    'An approved plan exists for the current task. If it is still in progress, continue executing it and do NOT re-plan or ask the user to re-approve unless the user explicitly asks to change the plan. If it is already complete, treat this only as background context.',
  ];
  if (reference.title) {
    lines.push(`Title: ${reference.title}`);
  }
  if (reference.path) {
    lines.push(`Path: ${reference.path}`);
    lines.push('Read that file when you need the full plan details.');
  }
  lines.push('</plan-reference>');
  return lines.join('\n');
}
