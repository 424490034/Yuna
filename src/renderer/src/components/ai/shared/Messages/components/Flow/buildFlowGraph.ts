// info buildFlowGraph — 从消息列表构建流图数据
// info 将消息的 parentId、siblingsGroupId、tool-call/tool-result 关系转为有向图

import type { FlowGraphData, FlowNode, FlowEdge } from './Flow.types';
import type { YuanUIMessage } from '../../../types/message';

/** 构建消息标识 */
function messageLabel(msg: YuanUIMessage): string {
  switch (msg.role) {
    case 'user':
      return '用户';
    case 'assistant':
      return '助手';
    case 'system':
      return '系统';
    default:
      return msg.role;
  }
}

/** 获取消息摘要（截取前 30 字符） */
function messageSummary(msg: YuanUIMessage): string {
  const text = msg.content || '';
  return text.length > 30 ? `${text.slice(0, 30)}…` : text;
}

/** 消息角色对应的图标颜色 */
function roleStatus(msg: YuanUIMessage): 'success' | 'error' | undefined {
  if (msg.metadata?.status === 'error') return 'error';
  if (msg.metadata?.status === 'success' || msg.role === 'user') return 'success';
  return undefined;
}

/**
 * 从消息列表构建流图数据
 * 遍历消息，建立 parent-child 关系链和 tool-call→tool-result 连接
 */
export function buildFlowGraph(messages: YuanUIMessage[]): FlowGraphData {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const messageMap = new Map(messages.map((m) => [m.id, m]));

  // info 1. 为每条消息创建节点
  for (const msg of messages) {
    const node: FlowNode = {
      id: msg.id,
      type: 'message',
      label: messageLabel(msg),
      subtitle: messageSummary(msg),
      messageId: msg.id,
      depth: 0,
      status: roleStatus(msg),
    };
    nodes.push(node);

    // info 2. 处理 parentId 关系（分支）
    if (msg.metadata?.parentId) {
      const parentId = msg.metadata.parentId;
      if (messageMap.has(parentId)) {
        edges.push({
          sourceId: parentId,
          targetId: msg.id,
          type: 'parent',
        });
      }
    }

    // info 3. 处理 siblingsGroupId（多模型对比 → 视为分支）
    // siblingsGroupId 会在下面统一处理

    // info 4. 处理 tool-call → tool-result 关系
    for (const part of msg.parts) {
      if (part.type === 'tool-call') {
        const toolNode: FlowNode = {
          id: `tool-${part.toolCallId}`,
          type: 'tool-call',
          label: part.toolName || '工具调用',
          subtitle: '',
          messageId: msg.id,
          depth: 0,
          status: 'running',
        };
        nodes.push(toolNode);

        edges.push({
          sourceId: msg.id,
          targetId: toolNode.id,
          type: 'tool-call',
        });
      }

      if (part.type === 'tool-result') {
        const resultNode: FlowNode = {
          id: `result-${part.id}`,
          type: 'tool-result',
          label: part.toolName || '工具结果',
          subtitle: part.result.length > 30 ? `${part.result.slice(0, 30)}…` : part.result,
          messageId: msg.id,
          depth: 0,
          status: 'success',
        };
        nodes.push(resultNode);

        // info 关联到对应的 tool-call
        const toolNodeId = `tool-${part.toolCallId}`;
        const hasToolCall = nodes.some((n) => n.id === toolNodeId);
        if (hasToolCall) {
          edges.push({
            sourceId: toolNodeId,
            targetId: resultNode.id,
            type: 'tool-call',
          });
        } else {
          edges.push({
            sourceId: msg.id,
            targetId: resultNode.id,
            type: 'tool-call',
          });
        }
      }
    }
  }

  // info 5. 处理 siblingsGroupId — 同组消息视为分支
  const siblingsMap = new Map<number, string[]>();
  for (const msg of messages) {
    if (msg.metadata?.siblingsGroupId !== undefined) {
      const groupId = msg.metadata.siblingsGroupId;
      if (!siblingsMap.has(groupId)) {
        siblingsMap.set(groupId, []);
      }
      siblingsMap.get(groupId)!.push(msg.id);
    }
  }

  for (const [, msgIds] of siblingsMap) {
    if (msgIds.length > 1) {
      // info 找到该组上一个消息作为源
      const firstMsg = messageMap.get(msgIds[0]);
      if (firstMsg && firstMsg.metadata?.parentId) {
        const parentMsg = messageMap.get(firstMsg.metadata.parentId);
        if (parentMsg) {
          for (const msgId of msgIds) {
            edges.push({
              sourceId: parentMsg.id,
              targetId: msgId,
              type: 'branch',
              label: '分支',
            });
          }
        }
      }
    }
  }

  // info 6. 计算深度（从根节点开始 BFS）
  const rootIds = nodes
    .filter((n) => n.type === 'message')
    .filter((n) => {
      const msg = messageMap.get(n.id);
      return !msg?.metadata?.parentId;
    })
    .map((n) => n.id);

  const visited = new Set<string>();
  const queue: Array<{ id: string; depth: number }> = rootIds.map((id) => ({ id, depth: 0 }));

  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);

    const node = nodes.find((n) => n.id === id);
    if (node) {
      node.depth = depth;
    }

    // info 查找子节点
    for (const edge of edges) {
      if (edge.sourceId === id && !visited.has(edge.targetId)) {
        queue.push({ id: edge.targetId, depth: depth + 1 });
      }
    }
  }

  return { nodes, edges };
}