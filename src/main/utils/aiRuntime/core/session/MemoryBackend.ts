import type { PersistenceBackend } from './PersistenceBackend';
import type { Topic, TopicStatus, PersistentMessage, PersistentMessagePart } from './types';
import { aiLogger } from '../../../logger';

// info 基于内存 Map 的 PersistenceBackend 默认实现
// info 方案C 阶段使用，方案B 阶段七替换为 SqliteBackend
export class MemoryBackend implements PersistenceBackend {
  // info Topic 存储 Map
  private topics: Map<string, Topic> = new Map();
  // info 消息存储 Map
  private messages: Map<string, PersistentMessage> = new Map();
  // info 上次清理时间戳
  private lastCleanup: number = Date.now();
  // info TTL 清理间隔（1 小时）
  private static readonly CLEANUP_INTERVAL_MS = 3600_000;
  // info 已删除 Topic 保留天数（7 天）
  private static readonly DELETED_TOPIC_TTL_DAYS = 7;
  // info 附件目录前缀
  private attachmentsDir?: string;

  constructor(attachmentsDir?: string) {
    this.attachmentsDir = attachmentsDir;
  }

  // info 生成唯一 ID
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  // info 创建 Topic
  async createTopic(topic: Omit<Topic, 'id' | 'createdAt' | 'updatedAt'>): Promise<Topic> {
    this.cleanup();
    const id = this.generateId();
    const now = Date.now();
    const newTopic: Topic = { ...topic, id, createdAt: now, updatedAt: now };
    this.topics.set(id, newTopic);
    aiLogger.info(`[MemoryBackend] Topic 创建: id=${id}, featureType=${topic.featureType}`);
    return newTopic;
  }

  // info 获取 Topic
  async getTopic(topicId: string): Promise<Topic | null> {
    this.cleanup();
    return this.topics.get(topicId) ?? null;
  }

  // info 列出 Topic
  async listTopics(featureType: string, filter?: { status?: TopicStatus }): Promise<Topic[]> {
    this.cleanup();
    let result = [...this.topics.values()].filter(
      (t) => t.featureType === featureType,
    );

    if (filter?.status) {
      result = result.filter((t) => t.status === filter.status);
    }

    // info 按 orderKey 降序排列（最新活跃在前）
    result.sort((a, b) => Number(b.orderKey) - Number(a.orderKey));

    return result;
  }

  // info 更新 Topic
  async updateTopic(
    topicId: string,
    patch: Partial<Pick<Topic, 'title' | 'status' | 'orderKey' | 'isNameManuallyEdited'>>,
  ): Promise<void> {
    const topic = this.topics.get(topicId);
    if (!topic) {
      aiLogger.warn(`[MemoryBackend] Topic 不存在: id=${topicId}`);
      return;
    }

    Object.assign(topic, patch, { updatedAt: Date.now() });
  }

  // info 删除 Topic
  async deleteTopic(topicId: string): Promise<void> {
    this.topics.delete(topicId);
    // info 清理关联消息
    for (const [msgId, msg] of this.messages) {
      if (msg.topicId === topicId) {
        this.messages.delete(msgId);
      }
    }
    aiLogger.info(`[MemoryBackend] Topic 已删除: id=${topicId}`);
  }

  // info 创建消息（msg.id 可选：渲染端透传 clientMessageId 时优先采用，冲突时回退生成 ID）
  async createMessage(
    msg: Omit<PersistentMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: number },
  ): Promise<PersistentMessage> {
    let id = msg.id ?? this.generateId();
    if (msg.id && this.messages.has(msg.id)) {
      aiLogger.warn(`[MemoryBackend] clientMessageId 冲突，回退生成 ID: ${msg.id}`);
      id = this.generateId();
    }
    const now = msg.createdAt ?? Date.now();
    const newMsg: PersistentMessage = { isActiveBranch: 1, ...msg, id, createdAt: now };
    this.messages.set(id, newMsg);
    return newMsg;
  }

  // info 更新消息
  async updateMessage(
    messageId: string,
    patch: Partial<Pick<PersistentMessage, 'content' | 'status' | 'modelId' | 'parts' | 'tokenUsage' | 'firstTokenAt' | 'completedAt' | 'schemaVersion' | 'siblingsGroupId' | 'isActiveBranch'>>,
  ): Promise<void> {
    const msg = this.messages.get(messageId);
    if (!msg) {
      aiLogger.warn(`[MemoryBackend] 消息不存在: id=${messageId}`);
      return;
    }

    Object.assign(msg, patch);
  }

  // info 获取消息
  async getMessage(messageId: string): Promise<PersistentMessage | null> {
    return this.messages.get(messageId) ?? null;
  }

  // info 删除消息（物理删除）
  async deleteMessage(messageId: string): Promise<void> {
    const target = this.messages.get(messageId);
    if (!target) return;
    for (const m of this.messages.values()) {
      if (m.parentId === messageId) {
        m.parentId = target.parentId;
      }
    }
    this.messages.delete(messageId);
  }

  // info 列出消息
  async listMessages(
    topicId: string,
    filter?: { parentId?: string; siblingsGroupId?: string },
  ): Promise<PersistentMessage[]> {
    let result = [...this.messages.values()].filter(
      (m) => m.topicId === topicId,
    );

    if (filter?.parentId) {
      result = result.filter((m) => m.parentId === filter.parentId);
    }
    if (filter?.siblingsGroupId) {
      result = result.filter((m) => m.siblingsGroupId === filter.siblingsGroupId);
    }

    // info 按创建时间升序排列
    result.sort((a, b) => a.createdAt - b.createdAt);

    return result;
  }

  // info 查找所有 pending 消息
  async findPendingMessages(): Promise<string[]> {
    return [...this.messages.values()]
      .filter((m) => m.status === 'pending')
      .map((m) => m.id);
  }

  // info 标记消息为 error
  async markMessagesError(messageIds: string[]): Promise<void> {
    let count = 0;
    for (const id of messageIds) {
      const msg = this.messages.get(id);
      if (msg) {
        msg.status = 'error';
        count++;
      }
    }
    if (count > 0) {
      aiLogger.info(`[MemoryBackend] 崩溃恢复: ${count} 条 pending 消息已标记为 error`);
    }
  }

  // info 标记消息已被压缩覆盖（打标不删行，原文仍可回看）
  async markMessagesCompacted(messageIds: string[], at: number): Promise<void> {
    let count = 0;
    for (const id of messageIds) {
      const msg = this.messages.get(id);
      if (msg) {
        msg.compactedAt = at;
        count += 1;
      }
    }
    if (count > 0) {
      aiLogger.info(`[MemoryBackend] 压缩打标: ${count} 条消息已标记为被压缩覆盖`);
    }
  }

  // info 创建兄弟分支消息
  // info 以 sourceId 为父消息，新建一条同一父节点下的分支消息
  async createSibling(
    sourceId: string,
    options?: { content?: string; parts?: PersistentMessagePart[] },
  ): Promise<PersistentMessage> {
    const source = this.messages.get(sourceId);
    if (!source) throw new Error(`Message ${sourceId} not found`);

    // info 分配/继承 siblingsGroupId
    let siblingsGroupId = source.siblingsGroupId;
    if (!siblingsGroupId || siblingsGroupId === '0') {
      siblingsGroupId = Date.now().toString();
      source.siblingsGroupId = siblingsGroupId;
    }

    // info 创建新消息（继承源消息的 role、topicId、parentId）
    const id = this.generateId();
    const now = Date.now();
    const newMsg: PersistentMessage = {
      id,
      topicId: source.topicId,
      parentId: source.parentId,
      siblingsGroupId,
      isActiveBranch: 1,
      role: source.role,
      content: options?.content ?? source.content,
      parts: options?.parts ?? source.parts,
      status: 'pending',
      modelId: source.modelId,
      createdAt: now,
    };
    this.messages.set(id, newMsg);

    // info 级联停用源行及其子孙行（fork 语义）：保证活跃路径唯一，历史取数不混入旧分支
    const descendants: string[] = [];
    const queue = [sourceId];
    while (queue.length > 0) {
      const pid = queue.shift() as string;
      for (const [msgId, m] of this.messages) {
        if (m.parentId === pid && !descendants.includes(msgId)) {
          descendants.push(msgId);
          queue.push(msgId);
        }
      }
    }
    source.isActiveBranch = 0;
    for (const descendantId of descendants) {
      const row = this.messages.get(descendantId);
      if (row) row.isActiveBranch = 0;
    }

    return newMsg;
  }

  // info 设置活跃分支
  // info 将指定 topic 下的某个节点设为当前活跃分支路径，返回该路径上的所有消息
  async setActiveBranch(topicId: string, nodeId: string): Promise<PersistentMessage[]> {
    // info 查询从 nodeId 到根的路径
    const path: PersistentMessage[] = [];
    let currentId: string | null = nodeId;
    while (currentId) {
      const msg = this.messages.get(currentId);
      if (!msg) break;
      path.unshift(msg);
      currentId = msg.parentId ?? null;
    }

    // info 将该话题所有消息 isActiveBranch = 0
    for (const msg of this.messages.values()) {
      if (msg.topicId === topicId) {
        msg.isActiveBranch = 0;
      }
    }

    // info 将路径上消息 isActiveBranch = 1
    for (const msg of path) {
      msg.isActiveBranch = 1;
    }

    return path;
  }

  // info 按兄弟分组 ID 列出消息
  // info 查询同一 siblingsGroupId 下的所有消息，按 createdAt 升序排列
  async listMessagesBySiblingsGroupId(siblingsGroupId: string): Promise<PersistentMessage[]> {
    const result = [...this.messages.values()]
      .filter((m) => m.siblingsGroupId === siblingsGroupId)
      .sort((a, b) => a.createdAt - b.createdAt);
    return result;
  }

  // info TTL 清理：移除 7 天前的已删除 Topic 及关联消息
  private cleanup(): void {
    const now = Date.now();
    if (now - this.lastCleanup < MemoryBackend.CLEANUP_INTERVAL_MS) {
      return;
    }
    this.lastCleanup = now;

    const cutoff = now - MemoryBackend.DELETED_TOPIC_TTL_DAYS * 24 * 3600_000;
    const toDelete: string[] = [];

    for (const [id, topic] of this.topics) {
      if (topic.status === 'deleted' && topic.updatedAt < cutoff) {
        toDelete.push(id);
      }
    }

    for (const id of toDelete) {
      this.topics.delete(id);
      for (const [msgId, msg] of this.messages) {
        if (msg.topicId === id) {
          this.messages.delete(msgId);
        }
      }
    }

    if (toDelete.length > 0) {
      aiLogger.info(`[MemoryBackend] TTL 清理: ${toDelete.length} 个过期 Topic 已移除`);
    }
  }
}
