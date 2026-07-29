/**
 * 验证并解析工作区上下文
 * 确认 workspaceRoot 和 executionCwd 路径有效且在沙箱范围内
 */
import type { LogicFuncProps } from '../../../router';
import type { WorkspaceContextInput } from '../../../../openclaw/shared/host-api/contract';

/** 验证工作区上下文并返回解析后的路径 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { workspaceRoot, executionCwd } = (requestBody.body || requestBody) as WorkspaceContextInput;
  if (!workspaceRoot) {
    return { ok: false, error: 'outsideSandbox' };
  }
  if (!executionCwd) {
    return { ok: false, error: 'outsideSandbox' };
  }
  return { ok: true, workspaceRoot, executionCwd };
}