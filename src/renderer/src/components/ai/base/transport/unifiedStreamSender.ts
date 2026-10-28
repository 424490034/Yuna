// info 统一流发送注册点 — 模块级发送能力槽
// info 用途：独立模式（V2ChatContentChat 内部状态）下，外部调用方（如 E2E 引导发送器）
// info 无法直接触达组件内部的 chatWithHistory.sendMessage — 通过此注册点获取当前活跃会话的
// info 发送能力（含 capabilities → edgeParams 合并语义，与组件内发送完全一致）
// info 生命周期：组件挂载注册、卸载注销；多实例并存时最后注册者生效（单活跃面板场景）

// info 发送函数签名（与 V2ChatContentChat.handleSendMessage 保持一致）
export type UnifiedStreamSender = (
  text: string,
  modelId?: string,
  capabilities?: Record<string, unknown>,
) => void;

// info 模块级发送槽（单例）
let activeSender: UnifiedStreamSender | null = null;

// info 注册当前活跃会话的发送能力（组件每次渲染覆盖为最新闭包）
export function registerUnifiedStreamSender(sender: UnifiedStreamSender): void {
  activeSender = sender;
}

// info 注销（组件卸载时；仅清除自己注册的引用，防误删后注册者的槽位）
export function unregisterUnifiedStreamSender(sender: UnifiedStreamSender): void {
  if (activeSender === sender) {
    activeSender = null;
  }
}

// info 经注册点发送（无注册者时静默忽略 — 调用方可用 hasUnifiedStreamSender 探测）
export function sendViaUnifiedStream(
  text: string,
  modelId?: string,
  capabilities?: Record<string, unknown>,
): void {
  activeSender?.(text, modelId, capabilities);
}

// info 探测是否有已注册的发送能力
export function hasUnifiedStreamSender(): boolean {
  return activeSender !== null;
}
