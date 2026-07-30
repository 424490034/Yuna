// info computeLayout 测试 — 流图布局算法（新签名）
// info 入参：Node<FlowNodeData>[] + Edge[]；返回 { layoutedNodes, layoutedEdges, width, height }

// info jsdom 环境缺少 structuredClone（Node 17+ API），dagre 3.x 内部依赖它
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (val: unknown) => {
    return JSON.parse(JSON.stringify(val));
  };
}

import { computeLayout, NODE_WIDTH, NODE_HEIGHT } from '../flowLayout';
import type { Node, Edge } from '@xyflow/react';
import type { FlowNodeData } from '../Flow.types';

/** 构建测试用 FlowNodeData */
function makeNodeData(overrides: Partial<FlowNodeData> = {}): FlowNodeData {
  return {
    messageId: 'm1',
    role: 'user',
    preview: '测试消息',
    createdAt: Date.now(),
    status: 'success',
    isActivePath: true,
    isInactiveBranch: false,
    isContextBoundary: false,
    isInputDraft: false,
    ...overrides,
  };
}

/** 构建 React Flow 节点 */
function makeNode(id: string, dataOverrides: Partial<FlowNodeData> = {}): Node<FlowNodeData> {
  return {
    id,
    type: 'message',
    position: { x: 0, y: 0 },
    data: makeNodeData({ messageId: id, ...dataOverrides }),
  };
}

/** 构建 React Flow 边 */
function makeEdge(source: string, target: string): Edge {
  return {
    id: `edge-${source}-${target}`,
    source,
    target,
  };
}

describe('computeLayout', () => {
  it('空节点列表返回空布局', () => {
    // info 无节点时 layoutedNodes/layoutedEdges 为空
    const result = computeLayout([], []);
    expect(result.layoutedNodes).toHaveLength(0);
    expect(result.layoutedEdges).toHaveLength(0);
  });

  it('为每个节点分配 position', () => {
    // info 布局后节点数量不变，position 有值
    const nodes = [makeNode('n1'), makeNode('n2', { role: 'assistant' })];
    const edges = [makeEdge('n1', 'n2')];
    const result = computeLayout(nodes, edges);
    expect(result.layoutedNodes).toHaveLength(2);
    for (const node of result.layoutedNodes) {
      expect(node.position).toBeDefined();
      expect(typeof node.position.x).toBe('number');
      expect(typeof node.position.y).toBe('number');
    }
  });

  it('父子节点 Y 坐标不同（TB 布局，父在上）', () => {
    // info rankdir=TB，父节点 Y 小于子节点 Y
    const nodes = [makeNode('n1'), makeNode('n2', { role: 'assistant' })];
    const edges = [makeEdge('n1', 'n2')];
    const result = computeLayout(nodes, edges);
    const n1 = result.layoutedNodes.find((n) => n.id === 'n1')!;
    const n2 = result.layoutedNodes.find((n) => n.id === 'n2')!;
    expect(n2.position.y).toBeGreaterThan(n1.position.y);
  });

  it('节点 style 包含固定尺寸', () => {
    // info 布局后节点 style 应包含 NODE_WIDTH 和 NODE_HEIGHT
    const nodes = [makeNode('n1')];
    const result = computeLayout(nodes, []);
    const node = result.layoutedNodes[0];
    expect(node.style).toBeDefined();
    expect(node.style!.width).toBe(NODE_WIDTH);
    expect(node.style!.height).toBe(NODE_HEIGHT);
  });

  it('边列表原样返回（layoutedEdges === edges 引用）', () => {
    // info layoutedEdges 直接透传入参 edges
    const nodes = [makeNode('n1'), makeNode('n2', { role: 'assistant' })];
    const edges = [makeEdge('n1', 'n2')];
    const result = computeLayout(nodes, edges);
    expect(result.layoutedEdges).toBe(edges);
    expect(result.layoutedEdges).toHaveLength(1);
  });

  it('画布尺寸覆盖所有节点（含边距）', () => {
    // info width/height 应至少覆盖最右下角节点的右下角
    const nodes = [
      makeNode('n1'),
      makeNode('n2', { role: 'assistant' }),
      makeNode('n3', { role: 'system' }),
    ];
    const edges = [makeEdge('n1', 'n2'), makeEdge('n2', 'n3')];
    const result = computeLayout(nodes, edges);
    // info 至少有一个节点的右边界 <= width
    const maxRight = Math.max(
      ...result.layoutedNodes.map((n) => n.position.x + NODE_WIDTH),
    );
    const maxBottom = Math.max(
      ...result.layoutedNodes.map((n) => n.position.y + NODE_HEIGHT),
    );
    expect(result.width).toBeGreaterThanOrEqual(maxRight);
    expect(result.height).toBeGreaterThanOrEqual(maxBottom);
  });

  it('三分支场景各节点位置不重叠（X 方向分散）', () => {
    // info 一个父节点三个子节点，子节点 X 坐标应互不相同
    const parent = makeNode('p');
    const c1 = makeNode('c1', { role: 'assistant' });
    const c2 = makeNode('c2', { role: 'assistant' });
    const c3 = makeNode('c3', { role: 'assistant' });
    const edges = [makeEdge('p', 'c1'), makeEdge('p', 'c2'), makeEdge('p', 'c3')];
    const result = computeLayout([parent, c1, c2, c3], edges);
    const xs = result.layoutedNodes
      .filter((n) => ['c1', 'c2', 'c3'].includes(n.id))
      .map((n) => n.position.x);
    // info 三个 X 坐标应互不相同
    expect(new Set(xs).size).toBe(3);
  });

  it('保留节点 data 字段', () => {
    // info 布局不应丢失 data 内容
    const nodes = [makeNode('n1', { preview: '保留测试' })];
    const result = computeLayout(nodes, []);
    expect(result.layoutedNodes[0].data.preview).toBe('保留测试');
    expect(result.layoutedNodes[0].data.role).toBe('user');
  });
});
