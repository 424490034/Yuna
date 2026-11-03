// src/main/utils/nodeServer/server/channels/qq/onebot/onebotForwardFetch.ts
// info 合并转发远程拉取：按 forward 段 id 调 get_forward_msg 并展开为正文（动作可注入，便于单测）

import { parseForwardNodes } from './onebotForwardParser';

// info 转发读取失败时的降级提示文案
export const FORWARD_FETCH_FAILED_HINT = '[合并转发消息读取失败]';

// info 拉取依赖
export interface ForwardFetchDeps {
  // info OneBot 动作调用（注入后可在无 WS 环境下单测）
  sendAction: (action: string, params: Record<string, unknown>) => Promise<unknown>;
  // info 单个 id 读取失败回调（用于适配器记 warn）
  onError?: (id: string, error: unknown) => void;
}

// info 从动作回包提取节点数组：兼容 data.messages 与 data 直接为数组两种形状
function extractMessages(data: unknown): unknown[] | null {
  if (Array.isArray(data)) {
    return data;
  }
  if (data && typeof data === 'object') {
    const messages = (data as { messages?: unknown }).messages;
    if (Array.isArray(messages)) {
      return messages;
    }
  }
  return null;
}

// info 逐个拉取 forward id 对应的合并转发并拼接正文；失败降级为提示文本，不静默丢消息
export async function fetchForwardText(
  ids: string[],
  deps: ForwardFetchDeps,
): Promise<string> {
  const blocks: string[] = [];
  for (const id of ids) {
    try {
      const data = await deps.sendAction('get_forward_msg', { id });
      const messages = extractMessages(data);
      if (!messages) {
        deps.onError?.(id, new Error('get_forward_msg 回包缺少 messages 数组'));
        blocks.push(FORWARD_FETCH_FAILED_HINT);
        continue;
      }
      const result = parseForwardNodes(messages);
      if (result && result.text) {
        blocks.push(result.text);
      }
    } catch (error) {
      deps.onError?.(id, error);
      blocks.push(FORWARD_FETCH_FAILED_HINT);
    }
  }
  return blocks.join('\n');
}
