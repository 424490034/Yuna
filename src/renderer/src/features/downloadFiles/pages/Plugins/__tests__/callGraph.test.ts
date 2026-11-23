import type {
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
} from '../../../../../../../main/utils/downloadPlugins/external';
import {
  collectRelatedNodeIds,
  filterCallGraph,
  layoutCallGraph,
  resolvePluginIdFromNode,
} from '../utils/callGraph';

/** 测试节点 */
const NODES: DownloadPluginGraphNode[] = [
  { id: 'hook:beforeCreate', label: 'beforeCreate', kind: 'hook' },
  { id: 'plugin:demo', label: 'Demo@1.0.0', kind: 'plugin' },
  { id: 'plugin:other', label: 'Other@1.0.0', kind: 'plugin' },
  { id: 'rule:demo:r1', label: 'r1', kind: 'rule' },
  { id: 'rule:other:r2', label: 'r2', kind: 'rule' },
];

/** 测试边 */
const EDGES: DownloadPluginGraphEdge[] = [
  { from: 'hook:beforeCreate', to: 'plugin:demo', label: 'invokes' },
  { from: 'plugin:demo', to: 'rule:demo:r1', label: 'urlRewrite' },
  { from: 'hook:beforeCreate', to: 'plugin:other', label: 'invokes' },
  { from: 'plugin:other', to: 'rule:other:r2', label: 'urlRewrite' },
];

describe('插件调用图工具', () => {
  it('无筛选时保留全部节点与边', () => {
    const view = filterCallGraph(NODES, EDGES);
    expect(view.nodes).toHaveLength(NODES.length);
    expect(view.edges).toHaveLength(EDGES.length);
    expect(view.matchedIds).toHaveLength(0);
  });

  it('按节点类型筛选并移除跨类型边', () => {
    const view = filterCallGraph(NODES, EDGES, { kind: 'plugin' });
    expect(view.nodes.map((node) => node.id)).toEqual([
      'plugin:demo',
      'plugin:other',
    ]);
    expect(view.edges).toHaveLength(0);
  });

  it('搜索命中节点时保留直接邻居', () => {
    const view = filterCallGraph(NODES, EDGES, { query: 'Demo@' });
    expect(view.matchedIds).toEqual(['plugin:demo']);
    expect(view.nodes.map((node) => node.id).sort()).toEqual([
      'hook:beforeCreate',
      'plugin:demo',
      'rule:demo:r1',
    ]);
    expect(view.edges).toHaveLength(2);
  });

  it('搜索钩子时仅保留相邻插件', () => {
    const view = filterCallGraph(NODES, EDGES, { query: 'before' });
    expect(view.matchedIds).toEqual(['hook:beforeCreate']);
    expect(view.nodes.map((node) => node.id).sort()).toEqual([
      'hook:beforeCreate',
      'plugin:demo',
      'plugin:other',
    ]);
    expect(view.edges).toHaveLength(2);
  });

  it('搜索无结果时返回空视图', () => {
    const view = filterCallGraph(NODES, EDGES, { query: 'missing' });
    expect(view.nodes).toHaveLength(0);
    expect(view.edges).toHaveLength(0);
    expect(view.matchedIds).toHaveLength(0);
  });

  it('按类型与搜索词组合筛选', () => {
    const view = filterCallGraph(NODES, EDGES, { kind: 'rule', query: 'r1' });
    expect(view.nodes.map((node) => node.id)).toEqual(['rule:demo:r1']);
    expect(view.matchedIds).toEqual(['rule:demo:r1']);
    expect(view.edges).toHaveLength(0);
  });

  it('按钩子、插件、规则三列布局', () => {
    const layout = layoutCallGraph(NODES);
    const positions = new Map(
      layout.nodes.map((item) => [item.node.id, item.x]),
    );
    expect(positions.get('hook:beforeCreate')).toBeLessThan(
      positions.get('plugin:demo') ?? 0,
    );
    expect(positions.get('plugin:demo')).toBeLessThan(
      positions.get('rule:demo:r1') ?? 0,
    );
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it('收集选中节点的直接邻居', () => {
    const related = collectRelatedNodeIds('plugin:demo', EDGES);
    expect([...related].sort()).toEqual([
      'hook:beforeCreate',
      'plugin:demo',
      'rule:demo:r1',
    ]);
  });

  it('解析插件节点标识', () => {
    expect(resolvePluginIdFromNode('plugin:demo')).toBe('demo');
    expect(resolvePluginIdFromNode('hook:beforeCreate')).toBeNull();
    expect(resolvePluginIdFromNode(null)).toBeNull();
  });
});
