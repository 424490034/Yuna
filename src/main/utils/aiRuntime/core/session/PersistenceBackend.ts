import type { Topic, TopicStatus } from './types';
import type { PersistentMessage } from './types';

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
  createMessage(
    msg: Omit<PersistentMessage, 'id' | 'createdAt'>,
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
      >
    >,
  ): Promise<void>;

  // info 获取消息
  getMessage(messageId: string): Promise<PersistentMessage | null>;

  // info 删除消息（物理删除）
  deleteMessage(messageId: string): Promise<void>;

  // info 列出消息
  // info 按 topicId 过滤，可选 parentId 过滤（消息树分支）
  listMessages(
    topicId: string,
    filter?: { parentId?: string },
  ): Promise<PersistentMessage[]>;

  // info 查找所有 pending 状态的消息 ID
  // info 用于崩溃恢复：应用启动时查找 zombie pending 消息
  findPendingMessages(): Promise<string[]>;

  // info 标记消息为 error 状态
  // info 用于崩溃恢复：将 zombie pending 消息标记为 error
  markMessagesError(messageIds: string[]): Promise<void>;
}
