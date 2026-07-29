import type { LogicFuncProps } from '../../../router';

// Simple in-memory store for workspace labels
const workspaceLabels: Record<string, string> = {};

/** 获取所有工作区标签 */
export async function getWorkspaceLabels(_props: LogicFuncProps<Record<string, unknown>, unknown>) {
  return { labels: workspaceLabels };
}

/** 设置指定工作区的标签 */
export async function setWorkspaceLabel({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { workspacePath, label } = (requestBody.body || requestBody) as { workspacePath?: string; label?: string };
  if (!workspacePath) return { ok: false, error: '缺少 workspacePath 参数' };
  workspaceLabels[workspacePath] = label || '';
  return { success: true };
}