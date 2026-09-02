// info Edge 统一流主题工具函数
// info 主题 ID 前缀约定：edge:<chatId>（与渲染端 IpcChatTransport.buildTopicId 对称）
// info chatId 即持久化会话 ID（DB topic.id），正常 chat 循环按 edgeParams.conversationId 持久化

const EDGE_TOPIC_PREFIX = 'edge:';

// info 判断 topicId 是否为 Edge 统一流主题
export function isEdgeTopic(topicId: string): boolean {
  return topicId.startsWith(EDGE_TOPIC_PREFIX);
}

// info 从 topicId 中提取持久化会话 ID（edge:<chatId> → chatId）
export function extractEdgeConversationId(topicId: string): string {
  if (!isEdgeTopic(topicId)) {
    throw new Error('不是有效的 Edge 统一流主题 ID: ' + topicId);
  }
  return topicId.slice(EDGE_TOPIC_PREFIX.length);
}

// info 构建 Edge 统一流主题 ID
export function buildEdgeTopicId(conversationId: string): string {
  return EDGE_TOPIC_PREFIX + conversationId;
}
