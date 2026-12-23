/**
 * 会话分支并排比较测试：共同祖先定位与分叉后左右尾部。
 */
import type { SessionGraphNode, SessionGraphPayload } from '../../../../../../agent-chat/src/types/sessionGraphTypes';
import { layoutSessionGraph } from '../../../../../../agent-chat/src/utils/sessionGraphLayout';
import { buildBranchComparison } from '../../../../../../agent-chat/src/utils/sessionGraphCompare';

/** 构造节点 */
function node(partial: Partial<SessionGraphNode> & Pick<SessionGraphNode, 'id' | 'parentId'>): SessionGraphNode {
  return {
    kind: 'message',
    role: 'assistant',
    text: partial.id,
    branchCount: 1,
    timestamp: 1,
    ...partial,
  };
}

describe('buildBranchComparison', () => {
  const payload: SessionGraphPayload = {
    currentLeafId: 'b2',
    nodes: [
      node({ id: 'u1', parentId: null, role: 'user' }),
      node({ id: 'a1', parentId: 'u1', text: '左侧回复' }),
      node({ id: 'b1', parentId: 'a1', text: '左侧续' }),
      node({ id: 'b2', parentId: 'u1', text: '右侧回复' }),
    ],
  };
  const rows = layoutSessionGraph(payload).rows;

  it('定位共同祖先并只保留分叉后的条目', () => {
    const comparison = buildBranchComparison(rows, 'b1', 'b2');
    expect(comparison?.common?.id).toBe('u1');
    expect(comparison?.left.map((entry) => entry.id)).toEqual(['a1', 'b1']);
    expect(comparison?.right.map((entry) => entry.id)).toEqual(['b2']);
    expect(comparison?.right[0]?.text).toBe('右侧回复');
  });

  it('同一行比较时两侧尾部为空', () => {
    const comparison = buildBranchComparison(rows, 'a1', 'a1');
    expect(comparison?.common?.id).toBe('a1');
    expect(comparison?.left).toEqual([]);
    expect(comparison?.right).toEqual([]);
  });

  it('行不存在返回 null', () => {
    expect(buildBranchComparison(rows, 'nope', 'b2')).toBeNull();
  });
});
