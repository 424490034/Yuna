/**
 * 计划文件持久化：把用户批准的计划写入工作区 `.yuna/plans/`，供后续读取与交接。
 *
 * 口径：
 * - 仅在工作区存在且计划正文非空时落盘；
 * - 已从既有文件执行（`fromAbsPath`）时不重复写入；
 * - 同名计划按独占创建自动追加序号，不覆盖历史计划。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { autosaveApprovedPlan } from './planAutosaveCore';

/** 计划执行载荷（与渲染层透传形状一致） */
export interface ApprovedPlanPayload {
  /** 计划标题 */
  planTitle?: string;
  /** 内联计划正文 */
  inlineMarkdown?: string;
  /** 既有计划文件绝对路径 */
  fromAbsPath?: string;
}

/** 工作区计划目录（相对工作区根） */
export const WORKSPACE_PLAN_DIR = path.join('.yuna', 'plans');

/**
 * 保存已批准计划到工作区
 *
 * @param workspaceRoot 工作区根（空表示无工作区，不落盘）
 * @param plan 计划载荷
 * @returns 落盘文件绝对路径；无需落盘时返回 null
 */
export async function saveApprovedPlanToWorkspace(
  workspaceRoot: string | undefined,
  plan: ApprovedPlanPayload | undefined,
): Promise<string | null> {
  if (!workspaceRoot || !plan) {
    return null;
  }
  const fromPath = plan.fromAbsPath?.trim();
  if (fromPath) {
    // info 既有计划文件已存在时直接复用，避免重复落盘
    try {
      const stat = await fs.stat(fromPath);
      if (stat.isFile() && stat.size > 0) {
        return fromPath;
      }
    } catch {
      // info 文件不存在则继续按内联正文落盘
    }
  }
  const content = plan.inlineMarkdown?.trim() ?? '';
  if (!content) {
    return null;
  }
  return autosaveApprovedPlan({
    enabled: true,
    cwd: workspaceRoot,
    configuredDir: path.join(workspaceRoot, WORKSPACE_PLAN_DIR),
    title: plan.planTitle?.trim() || '执行计划',
    planContent: content,
  });
}
