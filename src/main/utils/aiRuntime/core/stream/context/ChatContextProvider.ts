// info ChatContextProvider - 流式对话调度策略层接口
// info 统一路由架构核心：根据 topicId 选择对应 Provider，由 Provider 准备调度所需的 models/listeners
// info 参考模式，适配 yuan-platform 的 StreamManager + AgentSessionRuntimeService 架构

import type { StreamLifecycle } from '../lifecycle/StreamLifecycle';
import type { StreamListener } from '../types';

// info 统一流式请求体
// info 由 unifiedStreamChat handler 构造，传入 dispatchStreamRequest
export interface UnifiedStreamRequest {
  // info 会话主题标识（agent-session:<id> 或 edge 自定义 id）
  topicId: string;
  // info 触发类型
  // info submit-message: 用户发送新消息
  // info regenerate-message: 重新生成（不新建 user 行，主进程在 parentAnchorId 锚点下创建 assistant 分支）
  // info continue-conversation: 审批通过后链式继续（携带 approvalDecisions）
  // info steer-continuation: 当前流完成后消费 steer 队列中的消息
  trigger: 'submit-message' | 'regenerate-message' | 'continue-conversation' | 'steer-continuation';
  // info 用户消息内容（submit-message 必填，其余 trigger 可选）
  // info Edge AI 为纯文本，Agent Session 为纯文本
  userMessage?: string;
  // info Edge AI 扩展参数（elementContext/skillFilter 等）
  edgeParams?: Record<string, unknown>;
  // info Agent Session 扩展参数
  agentSessionParams?: {
    // info Agent 标识
    agentId: string;
    // info Agent 类型（claudeCode 等）
    agentType: string;
  };
  // info 推理力度（可选，仅 reasoning 模型有效）
  reasoningEffort?: string;
  // info 为本次调度预留的消息骨架（用于渲染端乐观更新）
  // info Provider 在持久化用户/助手消息行后填充，dispatcher 透传到 UnifiedStreamResponse
  reservedMessages?: unknown[];
  // info 多模型兄弟组 ID（同一轮次多模型并行时共享同一 groupId）
  // info 单模型场景可不填
  siblingsGroupId?: number;
  // info 父锚点消息 ID
  // info trigger='continue-conversation'：审批挂起时的助手消息行
  // info trigger='regenerate-message'：作为分支锚点的 user 消息行（主进程在其下创建 assistant 占位）
  parentAnchorId?: string;
  // info continue-conversation 专属：审批决策列表
  // info 仅 trigger='continue-conversation' 时有意义
  approvalDecisions?: ReadonlyArray<{
    // info 工具调用 ID
    toolCallId: string;
    // info 决策结果（approve=批准 / deny=拒绝）
    decision: 'approve' | 'deny';
  }>;
  // info steer-continuation 专属：已持久化的 steer 用户消息 ID
  // info 仅 trigger='steer-continuation' 时有意义，dispatcher 据此启动延续轮次
  steerUserMessageId?: string;
  // info 主进程内部调度标记：无交互响应方（频道消息 / 定时任务）时为 true
  // info 运行时不应启用 ask-the-user 类工具，渲染端请求不设置此字段
  headless?: boolean;
}

// info 调度上下文 - 传递给 Provider 的运行时状态
export interface DispatchContext {
  // info 当前 topic 是否有活跃流（true 时 Provider 可走 inject/steer 分支）
  hasLiveStream: boolean;
}

// info 预备的执行单元 - 每个模型执行对应一个
export interface PreparedModel {
  // info 模型标识
  modelId: string;
  // info 执行单元标识（用于 StreamManager 的 executionId）
  executionId: string;
  // info 启动函数 - 由 StreamManager.send 调用以启动流循环
  // info 返回流循环的 Promise，用于 setLoopPromise
  start: () => Promise<void>;
  // info 中止控制器（可选）
  abortController?: AbortController;
  // info OpenTelemetry 追踪 span（可选）
  // info 使用 unknown 类型，不强依赖 OTel 库，避免运行时耦合
  rootSpan?: unknown;
}

// info 预备的调度结果 - Provider.prepareDispatch 的返回值
export interface PreparedDispatch {
  // info 会话主题标识
  topicId: string;
  // info 执行单元列表（空列表表示 enqueue-only steer 分支）
  models: PreparedModel[];
  // info 额外监听器（Provider 创建的 listener，如 runtime listener）
  listeners: StreamListener[];
  // info 用户消息 ID（用于渲染端乐观更新）
  userMessageId?: string;
  // info steer 入队标记 - 设置此字段表示本次调度是 enqueue-only
  // info 由 Provider 自行通过 AgentSessionRuntimeService.pendingTurns 等机制入队
  // info dispatcher 不再据此调用 StreamManager（pendingSteerQueues 已移除）
  pendingSteerUserMessageId?: string;
  // info steer 时捕获的推理选择（与 pendingSteerUserMessageId 配对使用）
  // info 仅在 persistent provider 的 live-submit (steer) 分支设置
  pendingSteerReasoningEffort?: string;
  // info 为本次调度预留的消息骨架（用户/助手行，用于渲染端乐观更新）
  // info Provider 持久化消息行后填充，dispatcher 透传到 UnifiedStreamResponse
  reservedMessages?: unknown[];
  // info 多模型兄弟组 ID（同一轮次多模型并行时共享同一 groupId）
  // info 单模型场景可不填
  siblingsGroupId?: number;
  // info 是否多模型并行（当前 yuan-platform 仅单模型，保留字段供未来扩展）
  isMultiModel: boolean;
  // info 流生命周期策略（可选）- 决定广播 / 清理 / attach 行为
  // info 省略时 dispatcher 按 chat 生命周期处理（向后兼容）
  lifecycle?: StreamLifecycle;
}

// info ChatContextProvider 接口 - 流式对话调度策略
// info 每种会话类型（Agent Session / Edge AI）实现一个 Provider
// info dispatchStreamRequest 按 providers 数组顺序选择第一个 canHandle 返回 true 的 Provider
export interface ChatContextProvider {
  // info Provider 名称（用于日志）
  readonly name: string;

  // info 判断是否能处理该 topicId（同步、无副作用）
  canHandle(topicId: string): boolean;

  // info 准备调度 - 根据 topicId 和请求体构建 models/listeners
  // info ctx.hasLiveStream 为 true 时，Provider 应走 steer/inject 分支
  prepareDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
    ctx: DispatchContext,
  ): Promise<PreparedDispatch>;
}
