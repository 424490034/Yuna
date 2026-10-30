// info Edge 面板发送：合并静态扩展参数与 capabilities，并透传模型 id

// info 旧内核发送签名（与 useChatWithHistory.sendMessage 兼容）
export type EdgeKernelSend = (
  text: string,
  options: { modelId?: string; extraBody: Record<string, unknown> },
) => void;

// info 面板发送能力
export type EdgeDispatchSend = (
  text: string,
  modelId?: string,
  capabilities?: Record<string, unknown>,
) => boolean;

// info 构造面板发送入口
export function createEdgeDispatchSend(params: {
  // info 旧内核发送
  chatSendMessage: EdgeKernelSend;
  // info 当前会话 id（空会话拒绝发送）
  activeSessionId: string | null;
  // info 宿主静态扩展参数
  sendExtraBody: Record<string, unknown> | undefined;
}): EdgeDispatchSend {
  const { chatSendMessage, activeSessionId, sendExtraBody } = params;
  return (text, modelId, capabilities) => {
    if (!activeSessionId) {
      return false;
    }
    const { reasoningEffort, parentAnchorId, trigger, ...edgeCapabilities } =
      capabilities ?? {};
    const staticEdgeParams = (sendExtraBody?.edgeParams ?? {}) as Record<string, unknown>;
    chatSendMessage(text, {
      modelId,
      extraBody: {
        ...(sendExtraBody ?? {}),
        ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
        ...(parentAnchorId !== undefined ? { parentAnchorId } : {}),
        ...(trigger !== undefined ? { trigger } : {}),
        edgeParams: {
          ...staticEdgeParams,
          ...edgeCapabilities,
        },
      },
    });
    return true;
  };
}
