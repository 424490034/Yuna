// info 统一 Agent 会话 ID 生成规则
// info 基于 agentId + workspacePath 生成确定性 ID，相同参数复用同一 session

// info 生成确定性的 sessionId
// info 替换非法字符为 -，确保 sessionId 符合内部命名规范
export function generateSessionId(agentId: string, workspacePath: string): string {
  const raw = `${agentId}:${workspacePath}`;
  return raw.replace(/[^a-zA-Z0-9-]/g, '-');
}
