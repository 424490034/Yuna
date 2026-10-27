// info panelSource — Edge 侧栏消息投影与合并（历史 + 本次会话内存）
import type { YunaPanelChatMessage } from '../../../../ai/yunaPanel/types';

// info 把历史消息投影为 yuna 面板消息（过滤系统消息）
export function projectHistoryMessages(
  messages: ReadonlyArray<{ id: string; role: string; content: string }>,
): YunaPanelChatMessage[] {
  // info 投影结果
  const projected: YunaPanelChatMessage[] = [];
  for (const message of messages) {
    if (message.role !== 'user' && message.role !== 'assistant') {
      continue;
    }
    projected.push({ id: message.id, role: message.role, content: message.content });
  }
  return projected;
}

// info 合并持久化历史与本次会话内存消息（按 id 去重，内存消息覆盖同名历史内容）
export function mergePanelMessages(
  history: ReadonlyArray<YunaPanelChatMessage>,
  live: ReadonlyArray<YunaPanelChatMessage>,
): YunaPanelChatMessage[] {
  // info 去重后的消息表
  const merged = new Map<string, YunaPanelChatMessage>();
  // info 保持首次出现顺序的键列表
  const order: string[] = [];

  // info 写入一条消息（同 id 后者覆盖，顺序保持首次出现）
  const push = (message: YunaPanelChatMessage, fallbackKey: string): void => {
    const key = message.id ?? fallbackKey;
    if (!merged.has(key)) {
      order.push(key);
    }
    merged.set(key, message);
  };

  history.forEach((message, index) => push(message, `history-${index}`));
  live.forEach((message, index) => push(message, `live-${index}`));

  // info 按首次出现顺序输出
  const result: YunaPanelChatMessage[] = [];
  for (const key of order) {
    const message = merged.get(key);
    if (message) {
      result.push(message);
    }
  }
  return result;
}
