// info 持久化聊天上下文提供器 - 基于 SQLite 后端的默认 Provider
// info 作为 dispatcher 的 catch-all 兜底，放在 providers 数组最后
// info 核心职责：
// info   1. 从 PersistenceBackend 加载历史消息
// info   2. 持久化用户消息（assistant 占位符由 PersistenceListener.createPlaceholder 创建）
// info   3. 构建 PersistenceListener 绑定到占位符
// info   4. 构造 PreparedModel（通过注入的 startStreamFactory）
// info 适配 yuan-platform 架构：依赖注入 PersistenceBackend + startStreamFactory

import type { ModelMessage } from 'ai';
import { aiLogger } from '../../../../logger';
import type { PersistenceBackend } from '../../session/PersistenceBackend';
import type { PersistentMessage, PersistentMessagePart } from '../../session/types';
import { PersistenceListener } from '../../session/PersistenceListener';
import type { StreamListener } from '../types';
import type {
  ChatContextProvider,
  DispatchContext,
  PreparedDispatch,
  PreparedModel,
  UnifiedStreamRequest,
} from './ChatContextProvider';
import {
  resolveAssistantModelId,
  resolvePersistentSiblingsGroupId,
  type ModelResolutionDeps,
} from './modelResolution';

// info 启动流函数工厂的输入参数
export interface StartStreamParams {
  // info 话题 ID
  topicId: string;
  // info 模型 ID
  modelId: string;
  // info 历史消息（转换为 ModelMessage 格式）
  history: ModelMessage[];
  // info assistant 占位符消息 ID（PersistenceListener 绑定）
  assistantMessageId: string;
  // info 用户消息 ID（可选，用于流上下文关联）
  userMessageId?: string;
  // info 推理力度（可选，仅 reasoning 模型有效）
  reasoningEffort?: string;
}

// info 启动流函数工厂的返回值
export interface StartStreamResult {
  // info 流循环启动函数 - 由 StreamManager.send 调用
  start: () => Promise<void>;
  // info 中止控制器（可选）
  abortController?: AbortController;
}

// info PersistentChatContextProvider 依赖
export interface PersistentChatContextProviderDeps {
  // info 持久化后端（SqliteBackend 或 MemoryBackend）
  backend: PersistenceBackend;
  // info 启动函数工厂 - 根据请求和历史构造 start 函数
  // info Provider 负责创建消息和构建历史，factory 负责构造流启动逻辑
  startStreamFactory: (params: StartStreamParams) => StartStreamResult;
  // info 模型解析依赖（可选，未注入时使用默认模型）
  modelDeps?: ModelResolutionDeps;
  // info 默认 assistant ID（可选，用于无 topic 关联时的兜底）
  defaultAssistantId?: string;
  // info 默认模型 ID（可选，当请求和模型解析都未提供时使用）
  defaultModelId?: string;
}

// info 预留消息结构（用于渲染端乐观更新）
interface ReservedMessage {
  // info 消息 ID
  id: string;
  // info 角色
  role: 'user' | 'assistant';
  // info 文本内容
  content: string;
  // info 状态
  status: string;
  // info 模型 ID（assistant 消息携带，用于 UI 显示）
  modelId?: string;
}

// info 构造用户消息的预留消息
function toUserReservedMessage(msg: PersistentMessage): ReservedMessage {
  return {
    id: msg.id,
    role: 'user',
    content: msg.content,
    status: msg.status,
  };
}

// info 构造 assistant 占位符的预留消息
function toAssistantReservedMessage(
  messageId: string,
  modelId: string,
): ReservedMessage {
  return {
    id: messageId,
    role: 'assistant',
    content: '',
    status: 'pending',
    modelId,
  };
}

// info 将 PersistentMessage 转换为 ModelMessage（简化转换，用于历史构建）
// info 完整的 parts 转换由 runtime 负责，这里只提取文本内容
function toModelMessage(msg: PersistentMessage): ModelMessage {
  // info 优先使用 content 字段，其次从 parts 提取文本
  let content: string = msg.content;
  if (!content && msg.parts) {
    const textParts = msg.parts.filter(
      (p): p is { type: 'text'; text: string } => p.type === 'text',
    );
    content = textParts.map((p) => p.text).join('');
  }
  return {
    role: msg.role === 'assistant' ? 'assistant' : 'user',
    content,
  } as ModelMessage;
}

// info 应用审批决策到消息 parts
// info 遍历 tool-call parts，根据 decision 更新 approvalState
function applyApprovalDecisions(
  parts: PersistentMessagePart[] | undefined,
  decisions: ReadonlyArray<{ toolCallId: string; decision: 'approve' | 'deny' }>,
): PersistentMessagePart[] {
  if (!parts) return [];
  if (decisions.length === 0) return parts;

  return parts.map((part) => {
    if (part.type !== 'tool-call') return part;
    const decision = decisions.find((d) => d.toolCallId === part.toolCallId);
    if (!decision) return part;
    return {
      ...part,
      approvalState: 'approval-responded',
    };
  });
}

// info PersistentChatContextProvider 实现
// info catch-all provider - 匹配任何未被更具体 Provider 认领的 topicId
export class PersistentChatContextProvider implements ChatContextProvider {
  readonly name = 'persistent';

  constructor(private readonly deps: PersistentChatContextProviderDeps) {}

  // info catch-all provider - 匹配任何 topicId
  canHandle(): boolean {
    return true;
  }

  // info 准备调度 - 根据 trigger 类型分发到对应分支
  async prepareDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
    ctx: DispatchContext,
  ): Promise<PreparedDispatch> {
    // info continue-conversation: 审批通过后复用现有 assistant 锚点
    if (req.trigger === 'continue-conversation') {
      return this.prepareContinueDispatch(subscriber, req);
    }

    // info steer-continuation: 为已持久化的 steer 用户消息创建新 assistant 占位符
    if (req.trigger === 'steer-continuation') {
      return this.prepareSteerContinuation(subscriber, req);
    }

    // info submit-message + hasLiveStream: 创建 steer 用户消息入队
    if (ctx.hasLiveStream) {
      return this.prepareSteerEnqueue(subscriber, req);
    }

    // info submit-message + 空闲: 创建用户消息 + assistant 占位符
    return this.prepareSubmitDispatch(subscriber, req);
  }

  // info ============ submit-message 分支 ============

  // info 普通提交 - 创建用户消息，由 PersistenceListener 创建 assistant 占位符
  private async prepareSubmitDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
  ): Promise<PreparedDispatch> {
    if (!req.userMessage) {
      throw new Error('submit-message 触发器需要 userMessage 参数');
    }

    // info 解析模型 ID
    const modelId = this.resolveModelId(req);

    // info 创建用户消息
    const userMessage = await this.deps.backend.createMessage({
      topicId: req.topicId,
      role: 'user',
      content: req.userMessage,
      status: 'complete',
    });

    // info 构建历史消息（包含刚创建的用户消息）
    const history = await this.buildHistory(req.topicId);

    // info 创建 PersistenceListener
    // info createPlaceholder 会在后端创建 assistant 占位符并绑定 listener
    const persistenceListener = new PersistenceListener(
      this.deps.backend,
      `persistence-${userMessage.id}`,
      {
        onFailure: (event) => {
          aiLogger.error(
            `[PersistentChatContextProvider] 持久化失败: msgId=${event.messageId}, ` +
              `phase=${event.phase}, error=${String(event.error)}`,
          );
        },
      },
    );

    // info 解析 siblingsGroupId（单模型场景通常分配时间戳保证唯一）
    const siblingsGroupId = resolvePersistentSiblingsGroupId(
      [modelId],
      false,
      userMessage.id,
      this.deps.modelDeps,
    );

    // info 通过 createPlaceholder 创建 assistant 占位符并绑定 listener
    // info parentId 指向用户消息，建立消息树关系
    // info modelId 持久化到消息记录，用于消息流图节点标签显示
    // info siblingsGroupId 持久化到消息记录，用于多模型兄弟组关联
    const assistantMessageId = await persistenceListener.createPlaceholder(
      req.topicId,
      userMessage.id,
      modelId,
      siblingsGroupId != null ? String(siblingsGroupId) : undefined,
    );

    // info 构造启动函数
    const startResult = this.deps.startStreamFactory({
      topicId: req.topicId,
      modelId,
      history,
      assistantMessageId,
      userMessageId: userMessage.id,
      reasoningEffort: req.reasoningEffort,
    });

    const model: PreparedModel = {
      modelId,
      executionId: `persistent-${assistantMessageId}`,
      start: startResult.start,
      abortController: startResult.abortController,
    };

    return {
      topicId: req.topicId,
      models: [model],
      listeners: [subscriber, persistenceListener],
      userMessageId: userMessage.id,
      reservedMessages: [
        toUserReservedMessage(userMessage),
        toAssistantReservedMessage(assistantMessageId, modelId),
      ],
      siblingsGroupId: siblingsGroupId ?? Date.now(),
      isMultiModel: false,
    };
  }

  // info ============ steer 入队分支 ============

  // info 活跃流时的提交 - 创建 steer 用户消息，返回 pendingSteerUserMessageId
  // info dispatcher 据此调用 StreamManager.enqueuePendingSteer 入队
  private async prepareSteerEnqueue(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
  ): Promise<PreparedDispatch> {
    if (!req.userMessage) {
      throw new Error('submit-message 触发器需要 userMessage 参数');
    }

    // info 创建 steer 用户消息（已持久化，等当前流完成后消费）
    const steerMessage = await this.deps.backend.createMessage({
      topicId: req.topicId,
      role: 'user',
      content: req.userMessage,
      status: 'complete',
    });

    return {
      topicId: req.topicId,
      models: [],
      listeners: [subscriber],
      userMessageId: steerMessage.id,
      pendingSteerUserMessageId: steerMessage.id,
      pendingSteerReasoningEffort: req.reasoningEffort,
      reservedMessages: [toUserReservedMessage(steerMessage)],
      isMultiModel: false,
    };
  }

  // info ============ continue-conversation 分支 ============

  // info 审批通过后继续 - 复用现有 assistant 锚点，应用审批决策
  private async prepareContinueDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
  ): Promise<PreparedDispatch> {
    if (!req.parentAnchorId) {
      throw new Error('continue-conversation 触发器需要 parentAnchorId 参数');
    }

    // info 获取 assistant 锚点消息
    const anchor = await this.deps.backend.getMessage(req.parentAnchorId);
    if (!anchor) {
      throw new Error(`continue-conversation 锚点消息不存在: ${req.parentAnchorId}`);
    }
    if (anchor.role !== 'assistant') {
      throw new Error(
        `continue-conversation 锚点必须是 assistant 消息（实际为 '${anchor.role}'）`,
      );
    }
    if (anchor.topicId !== req.topicId) {
      throw new Error(
        `continue-conversation 锚点不属于 topic ${req.topicId}`,
      );
    }

    // info 应用审批决策到 parts
    const updatedParts = applyApprovalDecisions(
      anchor.parts,
      req.approvalDecisions ?? [],
    );

    // info 更新锚点状态为 pending（重新进入流式处理）
    await this.deps.backend.updateMessage(req.parentAnchorId, {
      parts: updatedParts,
      status: 'pending',
    });

    // info 解析模型 - continue 使用请求中的模型，或回退到默认
    const modelId = this.resolveModelId(req);
    const history = await this.buildHistory(req.topicId);

    // info 创建 PersistenceListener 绑定到锚点
    // info createPlaceholder 会创建新占位符，但 continue 需要复用锚点
    // info 所以这里创建一个新 listener，createPlaceholder 创建新占位符用于续写
    const persistenceListener = new PersistenceListener(
      this.deps.backend,
      `persistence-continue-${req.parentAnchorId}`,
      {
        onFailure: (event) => {
          aiLogger.error(
            `[PersistentChatContextProvider] continue 持久化失败: msgId=${event.messageId}`,
          );
        },
      },
    );

    // info 创建新的 assistant 占位符用于续写（parentId 指向锚点）
    // info modelId 持久化到消息记录，用于消息流图节点标签显示
    const assistantMessageId = await persistenceListener.createPlaceholder(
      req.topicId,
      req.parentAnchorId,
      modelId,
    );

    // info 构造启动函数
    const startResult = this.deps.startStreamFactory({
      topicId: req.topicId,
      modelId,
      history,
      assistantMessageId,
      reasoningEffort: undefined,
    });

    const model: PreparedModel = {
      modelId,
      executionId: `persistent-continue-${assistantMessageId}`,
      start: startResult.start,
      abortController: startResult.abortController,
    };

    return {
      topicId: req.topicId,
      models: [model],
      listeners: [subscriber, persistenceListener],
      isMultiModel: false,
    };
  }

  // info ============ steer-continuation 分支 ============

  // info steer 延续 - 为已持久化的 steer 用户消息创建新 assistant 占位符
  private async prepareSteerContinuation(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
  ): Promise<PreparedDispatch> {
    if (!req.steerUserMessageId) {
      throw new Error('steer-continuation 触发器需要 steerUserMessageId 参数');
    }

    // info 获取 steer 用户消息
    const steerMessage = await this.deps.backend.getMessage(req.steerUserMessageId);
    if (!steerMessage) {
      throw new Error(
        `steer-continuation 用户消息不存在: ${req.steerUserMessageId}`,
      );
    }
    if (steerMessage.role !== 'user') {
      throw new Error(
        `steer-continuation 锚点必须是 user 消息（实际为 '${steerMessage.role}'）`,
      );
    }
    if (steerMessage.topicId !== req.topicId) {
      throw new Error(
        `steer-continuation 锚点不属于 topic ${req.topicId}`,
      );
    }

    // info 解析模型
    const modelId = this.resolveModelId(req);

    // info 构建历史（包含 steer 用户消息）
    const history = await this.buildHistory(req.topicId);

    // info 创建 PersistenceListener
    const persistenceListener = new PersistenceListener(
      this.deps.backend,
      `persistence-steer-${req.steerUserMessageId}`,
      {
        onFailure: (event) => {
          aiLogger.error(
            `[PersistentChatContextProvider] steer 持久化失败: msgId=${event.messageId}`,
          );
        },
      },
    );

    // info 通过 createPlaceholder 创建 assistant 占位符
    // info parentId 指向 steer 用户消息，建立消息树关系
    // info modelId 持久化到消息记录，用于消息流图节点标签显示
    const assistantMessageId = await persistenceListener.createPlaceholder(
      req.topicId,
      req.steerUserMessageId,
      modelId,
    );

    // info 构造启动函数
    const startResult = this.deps.startStreamFactory({
      topicId: req.topicId,
      modelId,
      history,
      assistantMessageId,
      userMessageId: req.steerUserMessageId,
      reasoningEffort: req.reasoningEffort,
    });

    const model: PreparedModel = {
      modelId,
      executionId: `persistent-steer-${assistantMessageId}`,
      start: startResult.start,
      abortController: startResult.abortController,
    };

    return {
      topicId: req.topicId,
      models: [model],
      listeners: [subscriber, persistenceListener],
      reservedMessages: [toAssistantReservedMessage(assistantMessageId, modelId)],
      isMultiModel: false,
    };
  }

  // info ============ 辅助方法 ============

  // info 解析模型 ID - 优先级：请求参数 > 默认配置
  private resolveModelId(req: UnifiedStreamRequest): string {
    // info 优先从 edgeParams.modelId 提取
    const edgeModelId = req.edgeParams?.modelId as string | undefined;
    if (edgeModelId) return edgeModelId;

    // info 其次使用注入的默认模型 ID
    if (this.deps.defaultModelId) return this.deps.defaultModelId;

    // info 兜底：通过模型解析依赖获取
    try {
      const resolved = resolveAssistantModelId(
        { assistantId: this.deps.defaultAssistantId },
        this.deps.modelDeps,
      );
      return resolved.defaultModelId;
    } catch {
      // info 解析失败时返回占位模型 ID，让 runtime 报错
      return 'default-model';
    }
  }

  // info 构建历史消息 - 从后端加载并转换为 ModelMessage 格式
  private async buildHistory(topicId: string): Promise<ModelMessage[]> {
    const messages = await this.deps.backend.listMessages(topicId);
    // info 按 createdAt 升序排列（listMessages 已保证升序）
    // info 过滤掉 pending 状态的占位符（避免历史中包含未完成的消息）
    const completedMessages = messages.filter(
      (m) => m.status !== 'pending',
    );
    return completedMessages.map(toModelMessage);
  }
}
