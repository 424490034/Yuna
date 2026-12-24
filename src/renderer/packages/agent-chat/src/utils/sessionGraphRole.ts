/**
 * sessionGraphRole — 分支树行/子项的角色标签 key 解析。
 */

import type { SessionGraphNode } from '../types/sessionGraphTypes';

/**
 * 读取角色标签的 i18n key。
 * @param node 节点（至少含种类与角色）
 * @returns 翻译 key
 */
export function sessionGraphRoleKey(node: Pick<SessionGraphNode, 'kind' | 'role'>): string {
  if (node.kind === 'branch_summary') {
    return 'agent.sessionGraph.roleFork';
  }
  if (node.kind === 'compaction') {
    return 'agent.sessionGraph.roleCompaction';
  }
  if (node.role === 'user') {
    return 'agent.rewind.user';
  }
  if (node.role === 'tool') {
    return 'agent.sessionGraph.roleTool';
  }
  if (node.role === 'system') {
    return 'agent.sessionGraph.roleSystem';
  }
  return 'agent.rewind.assistant';
}
