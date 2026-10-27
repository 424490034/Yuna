// info Edge steer 延续 handler — StreamManager 链式调度回调（startNextChatTurn 续跑）
// info 职责：取回 steer 行 → 校验（存在/归属/role）→ 构造 steer-continuation req → dispatch
// info 失败一律 throw，由 StreamManager.failChatContinuation 收口并通知 carried listener

import {
  extractEdgeConversationId,
  isEdgeTopic,
} from '../../../agents/edge/topic';
import { SessionManager } from '../../sessionManager';
import { getSqliteBackend } from '../../session';
import { getStreamManager } from '../index';
import type { StreamListener } from '../types';
import type { UnifiedStreamRequest } from './ChatContextProvider';
import { dispatchStreamRequest } from './dispatch';
import { aiLogger } from '../../../../logger';

// info 合成空 listener — 无 carried listener 时 dispatch 仍需一个 subscriber 占位
// info kind 用 'ipc'：steer-continuation 是渲染端链式续跑场景，语义上等同渲染端订阅
function createSyntheticListener(topicId: string): StreamListener {
  return {
    id: `steer-continuation:${topicId}`,
    kind: 'ipc',
    onChunk: () => {},
    onDone: () => {},
    onPaused: () => {},
    onError: () => {},
    isAlive: () => true,
  };
}

// info Edge steer 延续 handler
// info topicId 为统一流主题（edge:<chatId>）；userMessageId 为入队即持久化的 user 行 ID
export async function edgeSteerContinuationHandler(
  topicId: string,
  userMessageId: string,
  reasoningEffort?: string,
  carriedListeners?: StreamListener[],
): Promise<void> {
  // info Edge 会话存储：与旧 FeatureAgent 相同的 SQLite 后端 + featureType 隔离
  const sessionManager = new SessionManager(undefined, getSqliteBackend(), 'edge');

  // info 取回已持久化的 steer user 行（入队即持久化，崩溃安全）
  const message = await sessionManager.getMessage(userMessageId);
  if (!message) {
    throw new Error(
      `[EdgeSteerContinuation] steer 消息不存在: id=${userMessageId}`,
    );
  }

  // info 归属校验：topicId（edge:<chatId>）反推持久化会话 ID，与行上 topicId 比对
  const conversationId = isEdgeTopic(topicId)
    ? extractEdgeConversationId(topicId)
    : topicId;
  if (message.topicId !== conversationId) {
    throw new Error(
      `[EdgeSteerContinuation] steer 消息跨会话: 行=${message.topicId}, 期望=${conversationId}`,
    );
  }
  if (message.role !== 'user') {
    throw new Error(
      `[EdgeSteerContinuation] steer 行角色非 user: ${message.role}`,
    );
  }

  // info D9 模型快照：行上 modelId 优先；缺失回退会话最近 assistant 行的 modelId（旧轮继承）
  let modelId = message.modelId;
  if (!modelId) {
    const history =
      (await sessionManager.getActiveBranchMessagesFull(conversationId)) ?? [];
    modelId = [...history]
      .reverse()
      .find((m) => m.role === 'assistant' && m.modelId)?.modelId;
  }

  const req: UnifiedStreamRequest = {
    topicId,
    trigger: 'steer-continuation',
    userMessage: message.content,
    steerUserMessageId: userMessageId,
    reasoningEffort,
    edgeParams: {
      conversationId,
      steerExcludeMessageId: userMessageId,
      ...(modelId ? { modelId } : {}),
    },
  };

  // info dispatch 启动续跑轮（D8 上下文过滤由 Provider 侧按 steerExcludeMessageId 完成）
  // info subscriber 取首个 carried listener；无 carried 时用合成 listener 占位
  const result = await dispatchStreamRequest(
    getStreamManager(),
    carriedListeners?.[0] ?? createSyntheticListener(topicId),
    req,
  );

  // info dispatch 内部吞错返回错误对象 — 转成 throw 让 failChatContinuation 收口
  if ('success' in result && result.success === false) {
    throw new Error(`[EdgeSteerContinuation] 续跑调度失败: ${result.error}`);
  }

  // info 多窗口补挂：其余 carried listener（首个已随 dispatch 挂载）挂回新流
  // info 流已终态清除时跳过（addListener 经 createStream 会悬挂空流）
  const manager = getStreamManager();
  if (manager.getStream(topicId)) {
    for (const listener of carriedListeners?.slice(1) ?? []) {
      manager.addListener(topicId, listener);
    }
  }

  aiLogger.info(
    `[EdgeSteerContinuation] steer 续跑已调度: topicId=${topicId}, steerUserMessageId=${userMessageId}`,
  );
}

// info 注册标记（幂等）
let registered = false;

// info 注册 Edge steer 延续 handler 到 StreamManager（幂等，多次调用只注册一次）
export function registerEdgeSteerContinuation(): void {
  if (registered) {
    return;
  }
  registered = true;
  getStreamManager().setSteerContinuationHandler(edgeSteerContinuationHandler);
  aiLogger.info('[EdgeSteerContinuation] steer 延续 handler 已注册');
}
