// info Edge 锚点重试：有有效模型时按锚点重发并携带 modelId，否则沿用内核重生成
import type { EdgeDispatchSend } from './edgeSend';

// info 重试所需的最小消息结构
export interface EdgeRegenerateMessage {
  // info 消息唯一标识
  id?: string;
  // info 消息角色
  role: 'user' | 'assistant';
  // info 消息正文
  content: string;
}

// info 重试所需的最小内核能力
export interface EdgeRegenerateChat<TMessage extends EdgeRegenerateMessage> {
  // info 当前内存消息列表
  messages: TMessage[];
  // info 内核原始重生成（无模型）
  regenerateFrom: (messageId: string) => void;
  // info 修剪本地消息列表
  setMessages: (messages: TMessage[]) => void;
}

// info 构造锚点重试回调
export function createEdgeRegenerateFrom<TMessage extends EdgeRegenerateMessage>(params: {
  // info 内核重试数据源
  chat: EdgeRegenerateChat<TMessage>;
  // info 面板发送入口
  dispatchSend: EdgeDispatchSend;
}): (messageId: string, modelId?: string) => void {
  const { chat, dispatchSend } = params;
  return (messageId, modelId) => {
    const anchorIndex = chat.messages.findIndex(
      (message) => message.id === messageId && message.role === 'user',
    );
    if (!modelId || anchorIndex < 0) {
      chat.regenerateFrom(messageId);
      return;
    }
    const anchor = chat.messages[anchorIndex];
    chat.setMessages(chat.messages.slice(0, anchorIndex + 1));
    dispatchSend(anchor.content, modelId, {
      parentAnchorId: messageId,
      trigger: 'regenerate-message',
    });
  };
}
