// info Agent Session 主题工具函数
// info 主题 ID 前缀约定：agent-session:<sessionId>

const AGENT_SESSION_PREFIX = 'agent-session:';

// info 判断 topicId 是否为 agent session 主题
export function isAgentSessionTopic(topicId: string): boolean {
  return topicId.startsWith(AGENT_SESSION_PREFIX);
}

// info 从 topicId 中提取 session ID
export function extractAgentSessionId(topicId: string): string {
  if (!isAgentSessionTopic(topicId)) {
    throw new Error('不是有效的 Agent Session 主题 ID: ' + topicId);
  }
  return topicId.slice(AGENT_SESSION_PREFIX.length);
}

// info 构建 Agent Session 主题 ID
export function buildAgentSessionTopicId(sessionId: string): string {
  return AGENT_SESSION_PREFIX + sessionId;
}