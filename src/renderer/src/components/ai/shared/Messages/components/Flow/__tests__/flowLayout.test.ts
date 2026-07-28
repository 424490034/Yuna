// info computeLayout 测试 — 流图布局算法

import { computeLayout } from '../flowLayout';
import type { FlowGraphData } from '../Flow.types';

/** 构建简单图数据 */
function makeGraph(overrides: Partial<FlowGraphData> = {}): FlowGraphData {
  return {
    nodes: [
      { id: 'n1', type: 'message', label: '用户', messageId: 'm1', depth: 0 },
      { id: 'n2', type: 'message', label: '助手', messageId: 'm2', depth: 1 },
    ],
    edges: [
      { sourceId: 'n1', targetId: 'n2', type: 'parent' },
    ],
    ...overrides,
  };
}

describe('computeLayout', () => {
  it('空图返回默认尺寸', () => {
    const result = computeLayout({ nodes: [], edges: [] });
    expect(result.nodes).toHaveLength(0);
    expect(result.canvasWidth).toBeGreaterThan(0);
    expect(result.canvasHeight).toBeGreaterThan(0);
  });

  it('为每个节点分配位置', () => {
    const result = computeLayout(makeGraph());
    expect(result.nodes).toHaveLength(2);
    for (const node of result.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.y).toBeGreaterThanOrEqual(0);
      expect(node.width).toBeGreaterThan(0);
      expect(node.height).toBeGreaterThan(0);
    }
  });

  it('深度不同的节点 Y 坐标不同', () => {
    const result = computeLayout(makeGraph());
    const n1 = result.nodes.find((n) => n.id === 'n1')!;
    const n2 = result.nodes.find((n) => n.id === 'n2')!;
    expect(n2.y).toBeGreaterThan(n1.y);
  });

  it('为边生成路径点', () => {
    const result = computeLayout(makeGraph());
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].pathPoints.length).toBeGreaterThanOrEqual(2);
  });

  it('画布尺寸包含所有节点', () => {
    const result = computeLayout(makeGraph());
    const maxX = Math.max(...result.nodes.map((n) => n.x + n.width));
    const maxY = Math.max(...result.nodes.map((n) => n.y + n.height));
    expect(result.canvasWidth).toBeGreaterThanOrEqual(maxX);
    expect(result.canvasHeight).toBeGreaterThanOrEqual(maxY);
  });
});