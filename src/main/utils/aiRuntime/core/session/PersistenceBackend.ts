import type { Topic, TopicStatus } from './types';
import type { PersistentMessage, PersistentMessagePart } from './types';

// info 重新导出 PersistentMessage 用于接口签名（ESLint 误报为未使用）
export type { PersistentMessage };

// info 持久化后端统一接口
// info 定义 Topic/Message CRUD 抽象方法，支持多种后端实现
export interface PersistenceBackend {
  // info 创建 Topic
  // info 返回完整 Topic 对象（含生成的 id + createdAt/updatedAt）
  createTopic(
    topic: Omit<Topic, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<Topic>;

  // info 获取 Topic
  getTopic(topicId: string): Promise<Topic | null>;

  // info 列出 Topics
  // info 按 featureType 过滤，可选 status 过滤，按 orderKey 降序排列
  listTopics(
    featureType: string,
    filter?: { status?: TopicStatus },
  ): Promise<Topic[]>;

  // info 更新 Topic
  updateTopic(
    topicId: string,
    patch: Partial<Pick<Topic, 'title' | 'status' | 'orderKey' | 'isNameManuallyEdited'>>,
  ): Promise<void>;

  // info 删除 Topic（物理删除）
  deleteTopic(topicId: string): Promise<void>;

  // info 创建消息
  // info 返回完整 PersistentMessage 对象（含生成的 id + createdAt）
  // info msg.id 可选：渲染端透传 clientMessageId 时优先采用（统一渲染端/DB ID 体系）
  // info msg.createdAt 可选：显式指定落位时间（压缩摘要需排在保留段之前时用）
  createMessage(
    msg: Omit<PersistentMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: number },
  ): Promise<PersistentMessage>;

  // info 更新消息
  updateMessage(
    messageId: string,
    patch: Partial<
      Pick<
        PersistentMessage,
        | 'content'
        | 'status'
        | 'modelId'
        | 'parts'
        | 'tokenUsage'
        | 'firstTokenAt'
        | 'completedAt'
        | 'schemaVersion'
        | 'siblingsGroupId'
        | 'isActiveBranch'
      >
    >,
  ): Promise<void>;

  // info 获取消息
  getMessage(messageId: string): Promise<PersistentMessage | null>;

  // info 删除消息（物理删除）
  deleteMessage(messageId: string): Promise<void>;

  // info 列出消息
  // info 按 topicId 过滤，可选 parentId 过滤（消息树分支），可选 siblingsGroupId 过滤
  listMessages(
    topicId: string,
    filter?: { parentId?: string; siblingsGroupId?: string },
  ): Promise<PersistentMessage[]>;

  // info 查找所有 pending 状态的消息 ID
  // info 用于崩溃恢复：应用启动时查找 zombie pending 消息
  findPendingMessages(): Promise<string[]>;

  // info 标记消息为 error 状态
  // info 用于崩溃恢复：将 zombie pending 消息标记为 error
  markMessagesError(messageIds: string[]): Promise<void>;

  // info 标记消息已被压缩覆盖（打标不删行）
  // info 显示层保留原文可回看，模型上下文口径据此过滤
  markMessagesCompacted(messageIds: string[], at: number): Promise<void>;

  // info 创建兄弟分支消息
  // info 以 sourceId 为父消息，新建一条同一父节点下的分支消息
  createSibling(
    sourceId: string,
    options?: { content?: string; parts?: PersistentMessagePart[] },
  ): Promise<PersistentMessage>;

  // info 设置活跃分支
  // info 将指定 topic 下的某个节点设为当前活跃分支，返回该分支下的所有消息
  setActiveBranch(topicId: string, nodeId: string): Promise<PersistentMessage[]>;

  // info 按兄弟分组 ID 列出消息
  // info 查询同一 siblingsGroupId 下的所有消息
  listMessagesBySiblingsGroupId(siblingsGroupId: string): Promise<PersistentMessage[]>;
}
