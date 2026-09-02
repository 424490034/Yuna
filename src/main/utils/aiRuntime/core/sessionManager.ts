import type { ModelMessage } from 'ai';
import { aiLogger } from '../../logger';
import type { PersistenceBackend } from './session/PersistenceBackend';
import type { SessionMeta, Session, PersistentMessage, PersistentMessagePart } from './session/types';

// info 重新导出 SessionMeta 和 Session 类型（向后兼容）
export type { SessionMeta, Session };

// info 会话管理器配置
interface SessionManagerConfig {
  // info 最大保留会话数
  maxSessions?: number;
  // info 会话最大保留轮数（每轮 = user + assistant）
  maxTurns?: number;
  // info 会话过期时间（毫秒），默认 30 分钟
  ttlMs?: number;
}

// info 默认配置
const DEFAULT_CONFIG: Required<SessionManagerConfig> = {
  maxSessions: 50,
  maxTurns: 20,
  ttlMs: 30 * 60 * 1000,
};

// info 会话管理器（无内存缓存版）
// info 所有方法直读直写 SQLite（PersistenceBackend），移除内存 Map 以避免缓存不一致
// info 保留 compact（对话摘要压缩）、树形历史、崩溃恢复等功能
export class SessionManager {
  // info 配置
  private config: Required<SessionManagerConfig>;
  // info 持久化后端（SQLite）
  private backend: PersistenceBackend | null = null;
  // info Feature 类型
  private featureType: string;

  constructor(
    config?: SessionManagerConfig,
    backend?: PersistenceBackend,
    featureType?: string,
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.backend = backend ?? null;
    this.featureType = featureType ?? 'unknown';

    // info 崩溃恢复（reconcileStalePendingMessages）已统一由 main.ts boot 序列
    // info 通过 StreamManager.reconcileStalePendingMessages(getSqliteBackend()) 调用
    // info TD1: 移除构造函数中的重复 reconcile，避免每个 FeatureAgent 创建时重复执行
  }

  // info 获取或创建会话，直读 SQLite，不存在则返回空 Session
  async getOrCreate(conversationId: string): Promise<Session> {
    if (!this.backend) {
      return this.emptySession(conversationId);
    }

    const topic = await this.backend.getTopic(conversationId);
    if (!topic) {
      return this.emptySession(conversationId);
    }

    const messages = await this.backend.listMessages(conversationId);
    return {
      meta: {
        id: topic.id,
        title: topic.title ?? '',
        createdAt: topic.createdAt,
        lastActiveAt: topic.updatedAt,
        messageCount: messages.length,
        isNameManuallyEdited: topic.isNameManuallyEdited ?? false,
      },
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })) as ModelMessage[],
    };
  }

  // info 获取会话消息历史，直读 SQLite
  // info 严格校验 featureType：杜绝跨 Agent 串台（不同 Feature 的 conversationId 必须匹配各自 featureType）
  async getMessages(conversationId: string): Promise<ModelMessage[]> {
    if (!this.backend) return [];

    // info 校验 conversationId 归属当前 featureType，不匹配则返回空（不中断对话）
    const topic = await this.backend.getTopic(conversationId);
    if (!topic || topic.featureType !== this.featureType) {
      aiLogger.warn(
        `[SessionManager] getMessages featureType 不匹配: 请求=${this.featureType}, 实际=${topic?.featureType ?? 'null'}, conversationId=${conversationId}`,
      );
      return [];
    }

    const messages = await this.backend.listMessages(conversationId);
    return messages.map((m) => ({
      role: m.role,
      content: m.content,
    })) as ModelMessage[];
  }

  // info 获取完整 PersistentMessage 列表（含 parts/id/metadata/createdAt）
  // info 用于前端历史消息加载，保留结构化 parts 和真实 ID
  // info 严格校验 featureType，与 getMessages 一致
  async getMessagesFull(conversationId: string): Promise<PersistentMessage[]> {
    if (!this.backend) return [];

    // info 校验 conversationId 归属当前 featureType
    const topic = await this.backend.getTopic(conversationId);
    if (!topic || topic.featureType !== this.featureType) {
      aiLogger.warn(
        `[SessionManager] getMessagesFull featureType 不匹配: 请求=${this.featureType}, 实际=${topic?.featureType ?? 'null'}, conversationId=${conversationId}`,
      );
      return [];
    }

    return await this.backend.listMessages(conversationId);
  }

  // info 追加消息到会话，直接写入 SQLite，返回消息 ID
  // info options 可选参数用于传递 parentId/siblingsGroupId（分支树/多模型持久化）
  // info options.clientMessageId：渲染端生成的用户消息 ID，存在时按此 ID 持久化（统一两套 ID 体系）
  // info 按消息 ID 查询单条消息（steer 延续轮校验 user 行归属用）
  // info backend 未初始化或消息不存在时返回 null
  async getMessage(messageId: string): Promise<PersistentMessage | null> {
    if (!this.backend) return null;
    const row = await this.backend.getMessage(messageId);
    return row ?? null;
  }

  async appendMessage(
    conversationId: string,
    message: ModelMessage,
    status?: PersistentMessage['status'],
    options?: {
      parentId?: string;
      siblingsGroupId?: string;
      clientMessageId?: string;
      modelId?: string;
    },
  ): Promise<string | undefined> {
    if (!this.backend) return undefined;

    const content =
      typeof message.content === 'string'
        ? message.content
        : JSON.stringify(message.content);

    // info 确保 Topic 存在
    const existingTopic = await this.backend.getTopic(conversationId);
    // info 严格校验 featureType：已存在的 Topic 必须归属当前 Feature，杜绝跨 Agent 写入污染
    if (existingTopic && existingTopic.featureType !== this.featureType) {
      aiLogger.error(
        `[SessionManager] appendMessage 拒绝跨 featureType 写入: 请求=${this.featureType}, 实际=${existingTopic.featureType}, conversationId=${conversationId}`,
      );
      return undefined;
    }
    if (!existingTopic) {
      // info 首次用户消息作为即时占位标题
      const title =
        message.role === 'user' ? content.slice(0, 40) : undefined;
      await this.backend.createTopic({
        assistantId: 'default',
        featureType: this.featureType,
        title,
        status: 'active',
        permissions: {
          canView: true,
          canEdit: true,
          canDelete: true,
          canExport: false,
        },
        orderKey: String(Date.now()),
      });
    } else {
      // info 首次用户消息作为占位标题（手动重命名过的会话跳过，默认占位标题如"新会话"也会被替换）
      if (
        message.role === 'user' &&
        !existingTopic.isNameManuallyEdited
      ) {
        // info 默认标题集合（会话创建时的占位值，需要被首条消息内容替换）
        const DEFAULT_TITLES = ['新会话', '壁纸新会话'];
        const isDefaultTitle = !existingTopic.title || DEFAULT_TITLES.includes(existingTopic.title);
        if (isDefaultTitle) {
          await this.backend.updateTopic(conversationId, {
            title: content.slice(0, 20),
          });
        }
      }
      // info 更新 orderKey 保持最近活跃排序
      await this.backend.updateTopic(conversationId, {
        orderKey: String(Date.now()),
      });
    }

    // info 写入消息（含 parentId/siblingsGroupId 用于分支树/多模型持久化；clientMessageId 统一渲染端/DB ID）
    // info modelId：消息行上的模型快照（steer 行记录用户选择，续跑轮读取，对齐 cherry）
    const created = await this.backend.createMessage({
      topicId: conversationId,
      role: message.role as PersistentMessage['role'],
      content,
      status: status ?? 'complete',
      parentId: options?.parentId,
      siblingsGroupId: options?.siblingsGroupId,
      modelId: options?.modelId,
      ...(options?.clientMessageId ? { id: options.clientMessageId } : {}),
    });
    aiLogger.info(
      `[SessionManager] appendMessage: role=${message.role}, conversationId=${conversationId}, id=${created.id}, status=${status ?? 'complete'}`,
    );
    return created.id;
  }

  // info 在指定 user 锚点下追加 assistant 兄弟分支占位（regenerate-message 语义，对齐 cherry-studio）
  // info siblingsGroupId 继承锚点下已有子消息的组 ID；无组时分配新组并回填历史子消息，保证分支切换可用
  // info 锚点下存在失败 assistant 子行（error/aborted）时原位重试：重置复用同一行，不新建分支
  // info 锚点非法（不存在/跨会话/非 user 角色）时返回 undefined，由调用方回退普通占位
  async appendSiblingAssistant(
    conversationId: string,
    parentAnchorId: string,
    status?: PersistentMessage['status'],
  ): Promise<string | undefined> {
    if (!this.backend) return undefined;

    // info 校验锚点：必须是本会话内的 user 消息行
    const anchor = await this.backend.getMessage(parentAnchorId);
    if (!anchor || anchor.topicId !== conversationId || anchor.role !== 'user') {
      aiLogger.error(
        `[SessionManager] appendSiblingAssistant 锚点非法: conversationId=${conversationId}, parentAnchorId=${parentAnchorId}, ` +
          `found=${!!anchor}, role=${anchor?.role ?? 'null'}`,
      );
      return undefined;
    }

    // info 查询锚点下现有子消息，继承已有的 siblingsGroupId
    const children = await this.backend.listMessages(conversationId, {
      parentId: parentAnchorId,
    });
    const existingGroupId = children.find(
      (m) => m.siblingsGroupId && m.siblingsGroupId !== '0',
    )?.siblingsGroupId;
    const siblingsGroupId = existingGroupId ?? Date.now().toString();

    // info 原位重试（对齐 cherry-studio retryMessageId 语义）：锚点下最新的失败 assistant 子行
    // info （error=异常 / aborted=用户停止）重置复用同一行，不新建分支（身份保持：sibling 位置/子孙不动）
    const failedChild = [...children]
      .reverse()
      .find(
        (c) =>
          c.role === 'assistant' &&
          (c.status === 'error' || c.status === 'aborted'),
      );

    let assistantId: string | undefined;
    if (failedChild) {
      // info 重置失败行：清空内容/parts、状态置为 pending、重新激活；行缺组时补组
      await this.backend.updateMessage(failedChild.id, {
        content: '',
        parts: [],
        status: status ?? 'pending',
        isActiveBranch: 1,
        ...(failedChild.siblingsGroupId && failedChild.siblingsGroupId !== '0'
          ? {}
          : { siblingsGroupId }),
      });
      assistantId = failedChild.id;
      aiLogger.info(
        `[SessionManager] appendSiblingAssistant 原位重试失败行: id=${failedChild.id}, conversationId=${conversationId}`,
      );
    } else {
      assistantId = await this.appendMessage(
        conversationId,
        { role: 'assistant', content: '' },
        status,
        { parentId: parentAnchorId, siblingsGroupId },
      );
    }

    // info 回填历史子消息的组 ID；新占位成为活跃末端，停用旧兄弟行（isActiveBranch=0）
    if (assistantId) {
      for (const child of children) {
        if (child.id === assistantId) continue;
        const patch: { siblingsGroupId?: string; isActiveBranch?: number } = {};
        if (!child.siblingsGroupId || child.siblingsGroupId === '0') {
          patch.siblingsGroupId = siblingsGroupId;
        }
        if (child.isActiveBranch !== 0) {
          patch.isActiveBranch = 0;
        }
        if (Object.keys(patch).length > 0) {
          await this.backend.updateMessage(child.id, patch);
        }
      }
    }

    aiLogger.info(
      `[SessionManager] appendSiblingAssistant: conversationId=${conversationId}, parentAnchorId=${parentAnchorId}, ` +
        `id=${assistantId ?? 'undefined'}, siblingsGroupId=${siblingsGroupId}, inherited=${!!existingGroupId}`,
    );
    return assistantId;
  }

  // info 读取活跃分支路径上的原始行（含 id/parts 等完整结构）
  private async getActiveRows(conversationId: string): Promise<PersistentMessage[]> {
    if (!this.backend) return [];
    const messages = await this.backend.listMessages(conversationId);
    return messages.filter(
      (m) => m.isActiveBranch === undefined || m.isActiveBranch === 1,
    );
  }

  // info 读取活跃分支路径上的消息（对齐 cherry-studio activeNode 语义）
  // info isActiveBranch=1（或历史数据缺省 undefined）的行构成 root→当前叶子路径；
  // info 被新分支停用的旧行（0）不进入上下文，避免重新生成的旧回复污染模型输入
  // info 连续 assistant 行合并为一条（审批续轮不再写入合成 user 行，拼接后对所有 provider 兼容）
  // info excludeMessageIds：按行 ID 排除（steer 续跑轮过滤 steer 行，D8 — 行已由 userMessage 参数注入）
  async getActiveBranchMessages(
    conversationId: string,
    excludeMessageIds?: string[],
  ): Promise<ModelMessage[]> {
    const active = await this.getActiveRows(conversationId);
    // info 排除集合（空参数时无排除行为）
    const excludeSet = new Set(excludeMessageIds);
    const merged: ModelMessage[] = [];
    for (const m of active) {
      if (excludeSet.has(m.id)) {
        continue;
      }
      const last = merged[merged.length - 1];
      if (m.role === 'assistant' && last && last.role === 'assistant') {
        last.content = [last.content, m.content].filter(Boolean).join('\n\n');
        continue;
      }
      merged.push({ role: m.role, content: m.content } as ModelMessage);
    }
    return merged;
  }

  // info 活跃分支的完整消息列表（含 id/parts 等结构，供前端历史加载）
  async getActiveBranchMessagesFull(conversationId: string): Promise<PersistentMessage[]> {
    return this.getActiveRows(conversationId);
  }

  // info 更新消息内容（流式完成后回填完整回复）
  async updateMessageContent(
    messageId: string,
    content: string,
    status?: PersistentMessage['status'],
  ): Promise<void> {
    if (!this.backend) return;
    aiLogger.info(
      `[SessionManager] updateMessageContent: id=${messageId}, content.length=${content.length}, status=${status ?? 'complete'}`,
    );
    const patch: Partial<Pick<PersistentMessage, 'content' | 'status'>> = { content };
    if (status) patch.status = status;
    await this.backend.updateMessage(messageId, patch);
  }

  // info 更新消息结构化 parts（工具调用/结果/错误等）
  async updateMessageParts(
    messageId: string,
    parts: PersistentMessagePart[],
  ): Promise<void> {
    if (!this.backend) return;
    aiLogger.info(
      `[SessionManager] updateMessageParts: id=${messageId}, parts=${parts.length}`,
    );
    await this.backend.updateMessage(messageId, { parts });
  }

  // info 清除指定会话（软删）
  async clearSession(conversationId: string): Promise<void> {
    if (this.backend) {
      await this.backend
        .updateTopic(conversationId, { status: 'deleted' })
        .catch((err) => {
          aiLogger.warn(
            `[SessionManager] 软删 Topic 失败: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }
    aiLogger.info(`[SessionManager] 清除会话: ${conversationId}`);
  }

  // info 获取所有会话元数据列表，直读 SQLite
  async listSessions(): Promise<SessionMeta[]> {
    if (!this.backend) return [];
    const topics = await this.backend.listTopics(this.featureType);
    if (topics.length === 0) return [];

    const metas = await Promise.all(
      topics.map(async (topic) => {
        const count = await this.backend!.listMessages(topic.id).then(
          (msgs) => msgs.length,
          () => 0,
        );
        return {
          id: topic.id,
          title: topic.title ?? '',
          createdAt: topic.createdAt,
          lastActiveAt: topic.updatedAt,
          messageCount: count,
          isNameManuallyEdited: topic.isNameManuallyEdited ?? false,
        } as SessionMeta;
      }),
    );

    return metas.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }

  // info 获取指定会话元数据，直读 SQLite
  async getSessionMeta(conversationId: string): Promise<SessionMeta | null> {
    if (!this.backend) return null;
    const topic = await this.backend.getTopic(conversationId);
    if (!topic) return null;
    const messages = await this.backend.listMessages(conversationId);
    return {
      id: topic.id,
      title: topic.title ?? '',
      createdAt: topic.createdAt,
      lastActiveAt: topic.updatedAt,
      messageCount: messages.length,
      isNameManuallyEdited: topic.isNameManuallyEdited ?? false,
    };
  }

  // info 更新会话标题（自动命名用，不改变 isNameManuallyEdited 标志）
  async updateTitle(conversationId: string, title: string): Promise<void> {
    if (!this.backend) return;
    await this.backend.updateTopic(conversationId, { title });
  }

  // info 手动重命名会话（置 isNameManuallyEdited 锁定，防止后续 AI 自动命名覆盖用户命名）
  async renameSession(conversationId: string, title: string): Promise<void> {
    if (!this.backend) return;
    await this.backend.updateTopic(conversationId, {
      title,
      isNameManuallyEdited: true,
    });
  }

  // info 清除所有会话
  async clearAll(): Promise<void> {
    if (!this.backend) return;
    const topics = await this.backend.listTopics(this.featureType);
    for (const topic of topics) {
      await this.backend
        .updateTopic(topic.id, { status: 'deleted' })
        .catch(() => {});
    }
    aiLogger.info('[SessionManager] 所有会话已清除');
  }

  // info M4: 对话压缩 — 用 summarizer 将旧消息合并为单条 summary 消息
  // info summarizer 由调用方注入（避免 SessionManager 直接依赖 AiRuntimeCore）
  // info keepRecentPairs: 保留最近 N 轮原始消息，仅压缩更早的历史
  // info 压缩后消息结构：[summary(assistant), ...recentMessages]
  async compact(
    conversationId: string,
    summarizer: (messages: ModelMessage[]) => Promise<string>,
    keepRecentPairs: number = 2,
  ): Promise<{ compactedCount: number; summaryLength: number } | undefined> {
    // info 基于活跃分支路径压缩（停用分支行不参与，保留段选择不错位）
    const messages = await this.getActiveBranchMessages(conversationId);
    if (messages.length === 0) return undefined;

    const totalMessages = messages.length;
    // info 至少需要 keepRecentPairs*2 + 2 条消息才值得压缩
    const minToCompact = keepRecentPairs * 2 + 2;
    if (totalMessages < minToCompact) {
      aiLogger.info(
        `[SessionManager] compact 跳过：消息数过少 (${totalMessages} < ${minToCompact})`,
      );
      return undefined;
    }

    // info 切分为待压缩段 + 保留段
    const keepCount = keepRecentPairs * 2;
    const toCompact = messages.slice(0, totalMessages - keepCount);
    const toKeep = messages.slice(totalMessages - keepCount);

    try {
      const summary = await summarizer(toCompact);
      const summaryMessage: ModelMessage = {
        role: 'assistant',
        content: `[对话历史摘要]\n${summary}`,
      };

      // info 先写 summary 消息，再写保留消息
      if (this.backend) {
        const topic = await this.backend.getTopic(conversationId);
        if (topic) {
          // info 物理删除旧消息
          await this.backend
            .deleteTopic(conversationId)
            .catch(() => {});
          // info 重新创建 Topic（保留元数据）
          await this.backend.createTopic({
            assistantId: topic.assistantId,
            featureType: topic.featureType,
            title: topic.title,
            isNameManuallyEdited: topic.isNameManuallyEdited,
            status: topic.status,
            permissions: topic.permissions,
            orderKey: String(Date.now()),
          });
          // info 写入压缩后的消息
          for (const msg of [summaryMessage, ...toKeep]) {
            const content = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
            await this.backend.createMessage({
              topicId: conversationId,
              role: msg.role as PersistentMessage['role'],
              content,
              status: 'complete',
            });
          }
        }
      }

      aiLogger.info(
        `[SessionManager] 会话已压缩: id=${conversationId}, ` +
          `compacted=${toCompact.length} → 1, kept=${toKeep.length}`,
      );

      return {
        compactedCount: toCompact.length,
        summaryLength: summary.length,
      };
    } catch (err) {
      aiLogger.warn(
        `[SessionManager] compact 失败：${err instanceof Error ? err.message : String(err)}`,
      );
      return undefined;
    }
  }

  // info M5: 树形历史 — 追加带 parentId/siblingsGroupId 的消息
  // info parentId/siblingsGroupId 直接写入 backend 持久化，不再依赖内存 Map
  async appendMessageWithTree(
    conversationId: string,
    message: ModelMessage,
    treeMeta?: { parentId?: string; siblingsGroupId?: string },
  ): Promise<string> {
    // info 通过 appendMessage 将 parentId/siblingsGroupId 直接持久化到 backend
    const messageId = await this.appendMessage(
      conversationId,
      message,
      undefined,
      treeMeta,
    );

    return messageId ?? '';
  }

  // info M5: 按 parentId 锚点收集从根到该节点的路径（树形历史展开）
  // info @deprecated 已委托给 collectTreePathFromBackend，不再依赖内存 treeShapeIndex
  async collectTreePath(
    conversationId: string,
    anchorMessageId: string,
  ): Promise<ModelMessage[]> {
    return this.collectTreePathFromBackend(conversationId, anchorMessageId);
  }

  // info M5: 从 backend 按树形结构精确回溯路径（依赖 parentId 字段）
  // info 与内存版 collectTreePath 区别：本方法走持久化层，支持分支
  async collectTreePathFromBackend(
    conversationId: string,
    anchorMessageId: string,
  ): Promise<ModelMessage[]> {
    if (!this.backend) return [];
    const allMessages = await this.backend.listMessages(conversationId);
    if (allMessages.length === 0) return [];

    // info 构建 id → message 映射
    const byId = new Map(allMessages.map((m) => [m.id, m]));
    if (!byId.has(anchorMessageId)) return [];

    // info 从 anchor 向上回溯
    const path: PersistentMessage[] = [];
    let current: PersistentMessage | undefined = byId.get(anchorMessageId);
    while (current) {
      path.unshift(current);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }

    return path.map((m) => ({
      role: m.role,
      content: m.content,
    })) as ModelMessage[];
  }

  // info M7: 崩溃后热恢复 — 从 backend 恢复到指定锚点消息
  async hydrateResumeToken(
    conversationId: string,
    resumeToken: string,
  ): Promise<Session | undefined> {
    if (!this.backend) {
      aiLogger.warn('[SessionManager] hydrateResumeToken 跳过：无 backend');
      return undefined;
    }

    // info resumeToken 格式：`topicId:lastMessageId`，标识恢复锚点
    const [topicId, lastMessageId] = resumeToken.split(':');
    if (topicId !== conversationId) {
      aiLogger.warn(
        `[SessionManager] resumeToken topicId 不匹配: ${topicId} vs ${conversationId}`,
      );
      return undefined;
    }

    // info 从 SQLite 读取会话
    const topic = await this.backend.getTopic(conversationId);
    if (!topic) return undefined;

    const allMessages = await this.backend.listMessages(conversationId);

    // info 截断到 lastMessageId（如果存在）
    let truncatedMessages = allMessages;
    if (lastMessageId) {
      const idx = allMessages.findIndex((m) => m.id === lastMessageId);
      if (idx >= 0) {
        truncatedMessages = allMessages.slice(0, idx + 1);
      }
    }

    return {
      meta: {
        id: topic.id,
        title: topic.title ?? '',
        createdAt: topic.createdAt,
        lastActiveAt: topic.updatedAt,
        messageCount: truncatedMessages.length,
        isNameManuallyEdited: topic.isNameManuallyEdited ?? false,
      },
      messages: truncatedMessages.map((m) => ({
        role: m.role,
        content: m.content,
      })) as ModelMessage[],
    };
  }

  // info M7: 生成 resumeToken（持久化最后一条消息 ID，崩溃后用于恢复）
  async generateResumeToken(conversationId: string): Promise<string | undefined> {
    if (!this.backend) return undefined;
    const messages = await this.backend.listMessages(conversationId);
    if (messages.length === 0) return undefined;
    const lastMessage = messages[messages.length - 1];
    return `${conversationId}:${lastMessage.id}`;
  }

  // info TD1: reconcileStalePendingMessages 已移除（dead code）
  // info 崩溃恢复统一由 main.ts 在 boot 序列中调用 StreamManager.reconcileStalePendingMessages(getSqliteBackend())
  // info SessionManager 不再承担 reconcile 职责，避免每个 FeatureAgent 创建时重复执行

  // info 获取持久化后端
  getBackend(): PersistenceBackend | null {
    return this.backend;
  }

  // info 设置持久化后端
  setBackend(backend: PersistenceBackend): void {
    this.backend = backend;
  }

  // info 获取会话总数
  async size(): Promise<number> {
    if (!this.backend) return 0;
    const topics = await this.backend.listTopics(this.featureType);
    return topics.length;
  }

  // info 创建空 Session 对象（用于 Topic 不存在时的返回值）
  private emptySession(conversationId: string): Session {
    return {
      meta: {
        id: conversationId,
        title: '',
        createdAt: Date.now(),
        lastActiveAt: Date.now(),
        messageCount: 0,
        isNameManuallyEdited: false,
      },
      messages: [],
    };
  }
}
