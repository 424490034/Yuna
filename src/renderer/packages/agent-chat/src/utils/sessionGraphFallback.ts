/**
 * sessionGraphFallback — 无会话条目树时用当前消息构造线性分支图。
 */

import type {
  SessionGraphNode,
  SessionGraphPayload,
} from '../types/sessionGraphTypes';

/** 可构造线性图的会话消息最小形状 */
export interface SessionGraphMessageLike {
  /** 消息 id */
  id?: string;
  /** 消息角色 */
  role: string;
  /** 消息正文 */
  content: string;
  /** 消息终态 */
  status?: string;
}

/**
 * 用当前展示消息构造线性分支图（无会话文件或读取失败时的降级数据源）。
 * @param messages 已有消息序列
 * @returns 线性图投影（仅保留已落库消息）
 */
export function linearGraphFromMessages(
  messages: readonly SessionGraphMessageLike[],
): SessionGraphPayload {
  const nodes: SessionGraphNode[] = [];
  let parentId: string | null = null;
  for (const message of messages) {
    if (!message.id) {
      continue;
    }
    nodes.push({
      id: message.id,
      parentId,
      kind: 'message',
      role: message.role,
      text: message.content.replace(/\s+/g, ' ').trim().slice(0, 240),
      ...(message.status ? { status: message.status } : {}),
      branchCount: 1,
      timestamp: nodes.length,
    });
    parentId = message.id;
  }
  return { nodes, currentLeafId: parentId };
}
