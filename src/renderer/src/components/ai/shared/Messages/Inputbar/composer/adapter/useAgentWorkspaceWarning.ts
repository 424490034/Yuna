// info Agent 工作区路径警告 hook
// info 校验工作区路径有效性，返回警告文案或 null

import { useMemo } from 'react';

// info 校验工作区路径并返回警告文案
// info enabled 为 false 时跳过校验（外部已提供警告）
export function useAgentWorkspaceWarning(
  workspacePath?: string,
  enabled = true,
): string | null {
  return useMemo(() => {
    if (!enabled || !workspacePath) return null;
    const trimmed = workspacePath.trim();
    if (!trimmed) return '工作区路径为空';
    // info Windows 盘符（C:\）或 POSIX 绝对路径（/）视为有效
    if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
      return null;
    }
    return '工作区路径格式无效';
  }, [workspacePath, enabled]);
}
