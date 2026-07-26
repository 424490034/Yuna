// info Steer Yield Feature
// info  src/main/utils/aiHelper/ai/feature/steerYieldFeature.ts
// info 当有挂起的 steer 消息时，在下一个安全的步骤边界让步当前聊天回合
// info 停止条件 OR 合并到 AgentOptions.stopWhen，触发时干净退出并由上层链接续答

import type { StopCondition, ToolSet } from 'ai';

import type { RequestFeature } from './RequestFeature';

// info 待处理的 steer 检查器类型（外部注入）
type PendingSteerChecker = (topicId: string) => boolean;

// info 模块级 steer 检查器（由外部模块通过 setSteerYieldChecker 注入）
let pendingSteerChecker: PendingSteerChecker | undefined;

// info 注入 steer 检查器
// info 由会话管理器等外部模块注册，用于检测当前 topic 是否有待处理的 steer 消息
export function setSteerYieldChecker(
  fn: PendingSteerChecker | undefined,
): void {
  pendingSteerChecker = fn;
}

// info 创建 steer yield 停止条件
// info 检查当前 topic 是否有待处理的 steer 消息，有则在当前步边界让步
function createSteerYieldStopCondition(
  topicId: string,
): StopCondition<ToolSet> {
  return () => {
    if (!pendingSteerChecker) return false;

    return pendingSteerChecker(topicId);
  };
}

// info Steer Yield Feature - 有 chatId 时激活，贡献 steer 让步停止条件
export const steerYieldFeature: RequestFeature = {
  name: 'steer-yield',

  // info 有 chatId 时激活
  applies: (scope) => {
    const topicId = scope.request.chatId as string | undefined;

    return Boolean(topicId);
  },

  // info 贡献 steer 让步停止条件
  contributeStopConditions: (scope) => {
    const topicId = scope.request.chatId as string | undefined;
    if (!topicId) return [];

    return [createSteerYieldStopCondition(topicId)];
  },
};
