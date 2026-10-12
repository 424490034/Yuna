/**
 * replayPolicyCore — provider 级拒绝消息的回放过滤策略。
 *
 * 部分 provider 会把「安全拒绝 / 敏感内容」作为终态 error 助手消息返回，
 * 这类消息不是可继续的对话内容；若原样回放会引发二次拒绝循环。
 * 本模块从回放序列中剔除这类消息，其余消息保持不变。
 */

/** 助手消息最小形状（仅声明判定所需字段，避免强耦合具体消息类型） */
export interface ReplayAssistantLike {
  // info 消息角色
  role: string;
  // info 停止原因（'error' 表示终态错误）
  stopReason?: string;
  // info 停止细节类型（refusal/sensitive 属 provider 级拒绝）
  stopDetails?: { type?: string };
}

// info 判定一条助手消息是否为 provider 级拒绝（终态 error 且细节为 refusal/sensitive）
export function isProviderRefusalMessage(message: ReplayAssistantLike): boolean {
  if (message.stopReason !== 'error') return false;
  const stopType = message.stopDetails?.type;
  return stopType === 'refusal' || stopType === 'sensitive';
}

// info 剔除 provider 级拒绝助手消息，保留其余消息（不改动输入数组）
export function filterProviderReplayMessages<T extends ReplayAssistantLike>(
  messages: readonly T[],
): T[] {
  return messages.filter(
    (message) => message.role !== 'assistant' || !isProviderRefusalMessage(message),
  );
}
