// info IRC 广播授权门：agent://all 只允许主代理发起，其余发送者一律拒绝
// info 子代理广播会唤醒全部在线同伴，且几乎都不是该消息的相关方，改为显式单目标投递
import type { AgentRef } from '../registry/agentRegistryCore';

// info 广播授权结果
export interface IrcBroadcastGate {
  // info 是否允许广播
  ok: boolean;
  // info 拒绝原因（面向模型的可读指引）
  error?: string;
}

// info 广播拒绝文案：指向显式单目标消息
export const IRC_BROADCAST_DENIED =
  'Only the main agent can broadcast (agent://all). Send agent://<id> to one peer instead.';

/**
 * 判定发送者能否广播。
 * 注册表查不到发送者时按拒绝处理（fail-closed），避免未登记会话广播。
 * @param senderId 发送者 agent id
 * @param lookup 注册表查找（装配侧注入）
 * @returns 授权结果
 */
export function resolveIrcBroadcastGate(
  senderId: string,
  lookup: (agentId: string) => AgentRef | undefined,
): IrcBroadcastGate {
  // info 仅主代理可广播；子代理/advisor/未知发送者一律拒绝
  if (lookup(senderId)?.kind === 'main') {
    return { ok: true };
  }
  return { ok: false, error: IRC_BROADCAST_DENIED };
}
