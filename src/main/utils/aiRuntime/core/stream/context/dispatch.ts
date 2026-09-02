// info dispatch - 统一流式请求调度函数
// info 选择 Provider -> 检测活跃流 -> prepareDispatch -> manager.send
// info 参考模式，适配 yuan-platform 的 StreamManager 架构

import { aiLogger } from '../../../../logger';
import type { StreamManager } from '../StreamManager';
import type { StreamListener } from '../types';
import type { StreamLifecycle } from '../lifecycle/StreamLifecycle';
import type {
  ChatContextProvider,
  PreparedDispatch,
  UnifiedStreamRequest,
} from './ChatContextProvider';
import { agentChatContextProvider } from './AgentChatContextProvider';
import { edgeChatContextProvider } from './EdgeChatContextProvider';

// info 重新导出 UnifiedStreamRequest 供 StreamManager 等模块引用
export type { UnifiedStreamRequest } from './ChatContextProvider';

// info send 方法的输入 - 由 dispatch 构造并传给 StreamManager.send
export interface SendInput {
  // info 会话主题标识
  topicId: string;
  // info 执行单元列表
  models: PreparedDispatch['models'];
  // info 额外监听器（注册到 StreamManager）
  listeners?: StreamListener[];
  // info 流生命周期策略（可选）- 决定广播 / 清理 / attach 行为
  // info 省略时 StreamManager 使用默认的对话流生命周期
  lifecycle?: StreamLifecycle;
}

// info send 方法的返回值
export interface SendResult {
  // info 调度模式：started=新建流 / injected=注入活跃流 / enqueued=仅入队
  mode: 'started' | 'injected' | 'enqueued';
  // info 执行单元 ID 列表
  executionIds: string[];
}

// info 统一调度响应 - 返回给 unifiedStreamChat handler
export interface UnifiedStreamResponse {
  // info 会话主题标识
  topicId: string;
  // info 调度模式
  mode: SendResult['mode'];
  // info 执行单元 ID 列表（多模型时多个）
  executionIds: string[];
  // info 用户消息 ID（用于渲染端乐观更新）
  userMessageId?: string;
  // info 为本次调度预留的消息骨架（透传自 PreparedDispatch，渲染端据此做乐观更新）
  reservedMessages?: unknown[];
  // info 多模型兄弟组 ID（透传自 PreparedDispatch，多模型并行 UI 据此分组）
  siblingsGroupId?: number;
}

// info 统一调度失败结果 - Provider 异常或无匹配 Provider 时返回
export interface UnifiedStreamError {
  // info 失败标记
  success: false;
  // info 错误消息
  error: string;
}

// info 统一调度结果 - 成功返回 UnifiedStreamResponse，失败返回 UnifiedStreamError
export type DispatchStreamResult = UnifiedStreamResponse | UnifiedStreamError;

// info Provider 优先级数组
// info 更具体的 Provider 放在前面，catch-all 放在最后
// info canHandle 必须互斥 - dispatcher 取第一个匹配项不再检查后续
const providers: readonly ChatContextProvider[] = [
  agentChatContextProvider,
  edgeChatContextProvider,
];

// info 统一流式请求调度函数
// info 选择 Provider -> 检测活跃流 -> prepareDispatch -> manager.send -> 返回结果
// info Provider 异常时返回结构化错误（UnifiedStreamError），不向调用方抛出
export async function dispatchStreamRequest(
  manager: StreamManager,
  subscriber: StreamListener,
  req: UnifiedStreamRequest,
): Promise<DispatchStreamResult> {
  try {
    // info 选择 Provider
    const provider = providers.find((p) => p.canHandle(req.topicId));
    if (!provider) {
      aiLogger.error(
        `[dispatch] 无匹配 Provider: topicId=${req.topicId}`,
      );
      return {
        success: false,
        error: `No ChatContextProvider can handle topicId: ${req.topicId}`,
      };
    }

    aiLogger.debug(
      `[dispatch] 调度流式请求: topicId=${req.topicId}, provider=${provider.name}`,
    );

    // info 检测活跃流 - busy submit 时 Provider 走 steer/inject 分支
    const hasLiveStream = manager.hasLiveStream(req.topicId);

    // info 调用 Provider.prepareDispatch
    const prepared = await provider.prepareDispatch(subscriber, req, {
      hasLiveStream,
    });

    // info steer 入队先于 send（对齐 cherry dispatch L129→L194 时序）
    // info 保证 send 时刻 hasPendingSteer 已生效（链式调度判定可观察）
    // info 竞态闭环：enqueuePendingSteer 以入队时刻 stream status 判定
    // info   live → 入队等链式 / done·无流 → 入队并立即调度 / aborted·error → 丢弃
    if (prepared.pendingSteerUserMessageId) {
      manager.enqueuePendingSteer(
        prepared.topicId,
        prepared.pendingSteerUserMessageId,
        prepared.pendingSteerReasoningEffort,
      );
    }

    // info 调用 manager.send 启动执行
    // info 透传 lifecycle 让 StreamManager 使用 Provider 指定的生命周期策略
    const result = manager.send({
      topicId: prepared.topicId,
      models: prepared.models,
      listeners: prepared.listeners,
      lifecycle: prepared.lifecycle,
    });

    return {
      topicId: prepared.topicId,
      mode: result.mode,
      executionIds: result.executionIds,
      userMessageId: prepared.userMessageId,
      // info 透传预留消息骨架，渲染端据此做乐观更新
      reservedMessages: prepared.reservedMessages,
      // info 透传多模型兄弟组 ID，渲染端据此分组多模型并行响应
      siblingsGroupId: prepared.siblingsGroupId,
    };
  } catch (err) {
    // info Provider 异常或 send 异常时返回结构化错误，避免向上层抛出
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.error(
      `[dispatch] 调度异常: topicId=${req.topicId}, error=${message}`,
    );
    return {
      success: false,
      error: message,
    };
  }
}
