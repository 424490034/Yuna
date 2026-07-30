// info buildFlowGraph - 从消息列表构建流图数据
// info 对齐 cherry-studio：activePath 回溯、分支三态、统计信息、context boundary 检测

import type { FlowGraphData, EdgeState } from './Flow.types';
import type { YuanUIMessage } from '../../../types/message';

/** 从消息内容提取预览文本（最多 160 字符） */
function extractPreview(msg: YuanUIMessage): string {
  const textParts = msg.parts.filter((p) => p.type === 'text');
  const text = textParts.map((p) => ('text' in p ? p.text : '')).join('');
  if (text) return text.length > 160 ? `${text.slice(0, 160)}…` : text;

  // info 无文本时尝试工具调用名称
  const toolParts = msg.parts.filter((p) => p.type === 'tool-call');
  if (toolParts.length > 0) {
    const name = ('toolName' in toolParts[0] ? toolParts[0].toolName : '') || '工具调用';
    return `[${name}]`;
  }

  return msg.content?.slice(0, 160) || '';
}

/** 从模型 ID 提取短标签（按 / 和 : 分割取最后一段） */
function getModelShortLabel(modelId?: string): string | undefined {
  if (!modelId) return undefined;
  // info 先按 / 分割取最后一段，再按 : 分割取最后一段
  // info 例如 "openai/gpt-4:latest" -> "gpt-4" -> "latest"
  const parts = modelId.split('/').at(-1)?.split(':').at(-1);
  return parts || undefined;
}

/** 推断节点状态 */
function inferStatus(msg: YuanUIMessage): 'success' | 'error' | 'streaming' | 'pending' {
  const status = msg.metadata?.status as string | undefined;
  if (status === 'error') return 'error';
  if (status === 'running' || status === 'streaming') return 'streaming';
  if (status === 'pending') return 'pending';
  return 'success';
}

/** 映射消息角色 */
function mapRole(role: string): 'user' | 'assistant' | 'system' | 'tool' {
  switch (role) {
    case 'user':
      return 'user';
    case 'assistant':
      return 'assistant';
    case 'system':
      return 'system';
    default:
      return 'tool';
  }
}

/** 检测消息是否为上下文边界（包含 clear-context 标记或元数据） */
function isContextBoundaryMessage(msg: YuanUIMessage): boolean {
  // info 检查 metadata 中的 contextBoundary 标记（运行时检查，metadata 可扩展）
  if ((msg.metadata as Record<string, unknown>)?.contextBoundary) return true;
  // info 检查 parts 中是否有 clear-context 类型（运行时检查，类型可能扩展）
  return msg.parts.some(
    (p) => (p.type as string) === 'data-clear-context' || (p.type as string) === 'clear-context',
  );
}

/**
 * 从消息列表构建流图数据
 * 遍历消息，建立 parent->child 边，计算 activePath（最后一条消息回溯到根）
 * @param messages 消息列表
 * @param activeNodeId 外部传入的活跃节点 ID（可选，优先于自动选择）
 */
export function buildFlowGraph(messages: YuanUIMessage[], activeNodeId?: string): FlowGraphData {
  const limited = messages.slice(-200);
  const messageMap = new Map(limited.map((m) => [m.id, m]));

  // info 1. 构建 parent->children 映射
  const childrenMap = new Map<string, string[]>();
  const parentMap = new Map<string, string>();

  for (const msg of limited) {
    const parentId = msg.metadata?.parentId;
    if (parentId && messageMap.has(parentId)) {
      parentMap.set(msg.id, parentId);
      if (!childrenMap.has(parentId)) {
        childrenMap.set(parentId, []);
      }
      childrenMap.get(parentId)!.push(msg.id);
    }
  }

  // info 2. 计算 activePath - 优先用外部传入的 activeNodeId，否则取最后一条非 system 消息
  let activeSourceId: string | undefined = activeNodeId;
  if (!activeSourceId) {
    const lastMessage = [...limited].reverse().find((m) => m.role !== 'system');
    activeSourceId = lastMessage?.id;
  }

  const activePath = new Set<string>();
  if (activeSourceId) {
    let current: string | undefined = activeSourceId;
    while (current) {
      activePath.add(current);
      current = parentMap.get(current);
    }
  }

  // info 3. 构建边列表 + 判断边的状态
  const edges: Array<{ source: string; target: string; state: EdgeState }> = [];
  let branchCount = 0;

  for (const [parentId, childIds] of childrenMap) {
    if (childIds.length > 1) {
      branchCount += childIds.length - 1;
    }

    for (const childId of childIds) {
      const parentActive = activePath.has(parentId);
      const childActive = activePath.has(childId);

      let state: EdgeState = 'default';
      if (parentActive && childActive) {
        state = 'active';
      } else if (parentActive && !childActive) {
        state = 'sibling';
      } else {
        state = 'inactive';
      }

      edges.push({ source: parentId, target: childId, state });
    }
  }

  // info 4. 统计信息
  const stats = {
    nodeCount: limited.length,
    branchCount,
    activePathLength: activePath.size,
  };

  return {
    nodeIds: limited.map((m) => m.id),
    edges,
    activePath,
    stats,
  };
}

/** 导出辅助函数供节点组件使用 */
export { extractPreview, getModelShortLabel, inferStatus, mapRole, isContextBoundaryMessage };
