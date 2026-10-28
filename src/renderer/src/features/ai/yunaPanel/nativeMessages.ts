// info 原生 yuna 会话消息投影：三入口共用，避免各写一份空白气泡过滤
import type { ChatMessage } from '../../../../packages/ide/src/features/yuna/panelEntry';

// info 判断空白 assistant：无正文、无思考、无终态标记、无结构化 part
function isBlankAssistant(message: ChatMessage): boolean {
  return (
    message.role === 'assistant' &&
    message.content.trim() === '' &&
    !message.thinking?.trim() &&
    !message.status &&
    (message.parts?.length ?? 0) === 0
  );
}

// info 过滤尾部空白 assistant，避免面板渲染无内容气泡
export function projectNativeMessages(
  messages: ReadonlyArray<ChatMessage>,
): ChatMessage[] {
  // info 浅拷贝后从尾部裁剪
  const projected = messages.slice();
  while (projected.length > 0) {
    // info 当前尾部消息
    const last = projected[projected.length - 1];
    if (!last || !isBlankAssistant(last)) {
      break;
    }
    projected.pop();
  }
  return projected;
}
