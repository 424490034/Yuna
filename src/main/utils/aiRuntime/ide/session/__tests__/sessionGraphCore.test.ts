/**
 * 会话分支图投影核心测试：线性链、分叉计数、簿记重挂与预览截断。
 */
import { buildSessionGraph, SESSION_GRAPH_PREVIEW_CHARS } from '../sessionGraphCore';
import type { SessionEntry } from '../sessionEntriesCore';

/** 构造消息条目 */
function message(
  id: string,
  parentId: string | null,
  role: 'user' | 'assistant' | 'tool',
  content = id,
): SessionEntry {
  return { id, parentId, timestamp: 1, kind: 'message', role, content };
}

/** 构造模型用量条目 */
function usage(id: string, parentId: string, activeLeafId?: string): SessionEntry {
  return {
    id,
    parentId,
    timestamp: 2,
    kind: 'model_usage',
    ...(activeLeafId ? { activeLeafId } : {}),
  };
}

describe('buildSessionGraph', () => {
  it('线性会话：末端计数恒为 1，当前 leaf 取末条消息', () => {
    const graph = buildSessionGraph([message('a', null, 'user'), message('b', 'a', 'assistant')]);
    expect(graph.nodes.map((node) => node.id)).toEqual(['a', 'b']);
    expect(graph.nodes.map((node) => node.branchCount)).toEqual([1, 1]);
    expect(graph.currentLeafId).toBe('b');
  });

  it('分叉会话：分叉点计数为子分支数，每个末端为 1', () => {
    const graph = buildSessionGraph([
      message('a', null, 'user'),
      message('b1', 'a', 'assistant'),
      message('b2', 'a', 'assistant'),
    ]);
    expect(graph.nodes.find((node) => node.id === 'a')?.branchCount).toBe(2);
    expect(graph.nodes.find((node) => node.id === 'b1')?.branchCount).toBe(1);
    expect(graph.nodes.find((node) => node.id === 'b2')?.branchCount).toBe(1);
  });

  it('回退到有子节点的条目时，当前 leaf 本身补计一个分支末端', () => {
    const graph = buildSessionGraph([
      message('a', null, 'user'),
      message('b1', 'a', 'assistant'),
      message('b2', 'a', 'assistant'),
      usage('u1', 'a', 'a'),
    ]);
    expect(graph.currentLeafId).toBe('a');
    expect(graph.nodes.find((node) => node.id === 'a')?.branchCount).toBe(3);
  });

  it('跳过簿记条目：子节点重挂到最近保留祖先，活动 leaf 同步重挂', () => {
    const graph = buildSessionGraph([
      message('a', null, 'user'),
      usage('u1', 'a', 'b'),
      message('b', 'u1', 'assistant'),
    ]);
    expect(graph.nodes.map((node) => node.id)).toEqual(['a', 'b']);
    expect(graph.nodes[1]?.parentId).toBe('a');
    expect(graph.currentLeafId).toBe('b');
  });

  it('分叉摘要保留在图中，并作为新分支节点参与计数', () => {
    const graph = buildSessionGraph([
      message('a', null, 'user'),
      { id: 'br', parentId: 'a', timestamp: 3, kind: 'branch_summary', summary: '回退摘要' },
      message('c', 'br', 'user'),
    ]);
    expect(graph.nodes.map((node) => node.kind)).toEqual(['message', 'branch_summary', 'message']);
    expect(graph.nodes.find((node) => node.id === 'a')?.branchCount).toBe(1);
    expect(graph.nodes.find((node) => node.id === 'br')?.text).toBe('回退摘要');
  });

  it('预览折叠空白并按上限截断', () => {
    const longText = `  第一行\n\n${'x'.repeat(SESSION_GRAPH_PREVIEW_CHARS + 10)}  `;
    const graph = buildSessionGraph([message('a', null, 'user', longText)]);
    const text = graph.nodes[0]?.text ?? '';
    expect(text.endsWith('…')).toBe(true);
    expect(text.length).toBe(SESSION_GRAPH_PREVIEW_CHARS + 1);
    expect(text.includes('\n')).toBe(false);
  });

  it('没有对话条目时返回空图', () => {
    const graph = buildSessionGraph([usage('u1', 'root')]);
    expect(graph.nodes).toEqual([]);
    expect(graph.currentLeafId).toBeNull();
  });
});
