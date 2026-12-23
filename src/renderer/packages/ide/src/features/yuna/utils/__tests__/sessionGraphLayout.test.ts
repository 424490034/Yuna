/**
 * 会话分支树布局测试：分支展开顺序、连接符、活动路径、初始定位与 lane 窗口。
 */
import { layoutSessionGraph } from '../../../../../../agent-chat/src/utils/sessionGraphLayout';
import {
  moveSelectableRow,
  moveUserTurnRow,
  resolveInitialRowIndex,
} from '../../../../../../agent-chat/src/utils/sessionGraphNavigation';
import { linearGraphFromMessages } from '../../../../../../agent-chat/src/utils/sessionGraphFallback';
import { windowLaneRange } from '../../../../../../agent-chat/src/utils/sessionGraphWindow';
import type { SessionGraphNode, SessionGraphPayload } from '../../../../../../agent-chat/src/types/sessionGraphTypes';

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

describe('layoutSessionGraph', () => {
  const payload: SessionGraphPayload = {
    currentLeafId: 'b2',
    nodes: [
      node({ id: 'a', parentId: null, branchCount: 2, role: 'user' }),
      node({ id: 'b1', parentId: 'a', role: 'assistant' }),
      node({ id: 'b1x', parentId: 'b1', role: 'user' }),
      node({ id: 'b2', parentId: 'a', role: 'assistant' }),
    ],
  };

  it('活动分支先展开，支线以更深一层并在闭合处画 └─', () => {
    const layout = layoutSessionGraph(payload);
    expect(layout.rows.map((row) => row.id)).toEqual(['a', 'b1', 'b1x', 'b2']);
    expect(layout.rows.find((row) => row.id === 'a')?.isFork).toBe(true);
    expect(layout.rows.find((row) => row.id === 'b1')?.connector).toBe('corner');
    expect(layout.rows.find((row) => row.id === 'b1')?.depth).toBe(1);
    expect(layout.rows.find((row) => row.id === 'b2')?.active).toBe(true);
    expect(layout.rows.find((row) => row.id === 'b2')?.isCurrentLeaf).toBe(true);
  });

  it('分支计数取节点子树末端数', () => {
    const layout = layoutSessionGraph(payload);
    expect(layout.rows.find((row) => row.id === 'a')?.branchCount).toBe(2);
    expect(layout.rows.find((row) => row.id === 'b1')?.branchCount).toBe(1);
  });

  it('当前展示消息下标按 id 映射，非当前分支条目为 null', () => {
    const layout = layoutSessionGraph(payload, new Map([['a', 0], ['b2', 1]]));
    expect(layout.rows.find((row) => row.id === 'a')?.messageIndex).toBe(0);
    expect(layout.rows.find((row) => row.id === 'b2')?.messageIndex).toBe(1);
    expect(layout.rows.find((row) => row.id === 'b1')?.messageIndex).toBeNull();
  });
});

describe('linearGraphFromMessages', () => {
  it('仅保留已落库消息并串成线性链', () => {
    const graph = linearGraphFromMessages([
      { id: 'u1', role: 'user', content: '第一行\n第二行' },
      { role: 'assistant', content: '未落库' },
      { id: 'a1', role: 'assistant', content: '回复' },
    ]);
    expect(graph.nodes.map((item) => item.id)).toEqual(['u1', 'a1']);
    expect(graph.nodes[0]?.text).toBe('第一行 第二行');
    expect(graph.nodes[1]?.parentId).toBe('u1');
    expect(graph.currentLeafId).toBe('a1');
  });
});

describe('sessionGraph navigation', () => {
  const layout = layoutSessionGraph({
    currentLeafId: 'a2',
    nodes: [
      node({ id: 'u1', parentId: null, role: 'user' }),
      node({ id: 'a1', parentId: 'u1' }),
      node({ id: 'u2', parentId: 'a1', role: 'user' }),
      node({ id: 'a2', parentId: 'u2' }),
      node({ id: 'fork', parentId: 'a1', role: 'user' }),
    ],
  });

  it('初始定位优先指定消息，否则落到活动分支最新可回退行', () => {
    expect(resolveInitialRowIndex(layout.rows, 'a1')).toBe(1);
    expect(resolveInitialRowIndex(layout.rows)).toBe(4);
  });

  it('方向键只落在可回退行，左右跳到用户轮次', () => {
    expect(moveSelectableRow(layout.rows, 0, 1)).toBe(1);
    expect(moveUserTurnRow(layout.rows, 1, 1)).toBe(3);
    expect(moveUserTurnRow(layout.rows, 3, -1)).toBe(0);
  });
});

describe('windowLaneRange', () => {
  it('未超宽时全量返回', () => {
    expect(windowLaneRange(3, 1, 6)).toEqual({ start: 0, end: 3, left: false, right: false });
  });

  it('超宽时以选中列居中并标记两侧省略', () => {
    const window = windowLaneRange(10, 5, 6);
    expect(window.end - window.start).toBe(4);
    expect(window.start).toBeGreaterThan(0);
    expect(window.end).toBeLessThan(10);
    expect(window.left).toBe(true);
    expect(window.right).toBe(true);
  });

  it('靠近边界时贴边且仅标记一侧', () => {
    expect(windowLaneRange(10, 0, 5)).toMatchObject({ start: 0, left: false, right: true });
    expect(windowLaneRange(10, 9, 5)).toMatchObject({ end: 10, left: true, right: false });
  });
});
