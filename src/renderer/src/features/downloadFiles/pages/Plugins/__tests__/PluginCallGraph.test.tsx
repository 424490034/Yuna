import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { setCurrentLocale, t } from '../../../i18n';
import type {
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
} from '../../../../../../../main/utils/downloadPlugins/external';
import { PluginCallGraph } from '../components/PluginCallGraph';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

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

/** 渲染调用图 */
const renderGraph = (overrides: {
  nodes?: DownloadPluginGraphNode[];
  edges?: DownloadPluginGraphEdge[];
  onSelectPlugin?: (id: string) => void;
  onOpenPlugin?: (id: string) => void;
} = {}) => {
  const onSelectPlugin = overrides.onSelectPlugin ?? jest.fn();
  const onOpenPlugin = overrides.onOpenPlugin ?? jest.fn();
  render(
    <PluginCallGraph
      nodes={overrides.nodes ?? NODES}
      edges={overrides.edges ?? EDGES}
      loading={false}
      activePluginId="demo"
      onSelectPlugin={onSelectPlugin}
      onOpenPlugin={onOpenPlugin}
      onRefresh={jest.fn()}
    />,
  );
  return { onSelectPlugin, onOpenPlugin };
};

describe('PluginCallGraph', () => {
  it('展示节点、图例与选中插件详情入口', async () => {
    const { onOpenPlugin } = renderGraph();
    expect(screen.getAllByText(t('Hook')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t('Plugin')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t('Rule')).length).toBeGreaterThan(0);
    const pluginNode = screen.getByRole('button', { name: /Demo@1\.0\.0/ });
    expect(pluginNode).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(
      await screen.findByRole('button', { name: t('Open plugin details') }),
    );
    expect(onOpenPlugin).toHaveBeenCalledWith('demo');
  });

  it('点击节点高亮相关节点并定位插件', () => {
    const { onSelectPlugin } = renderGraph();
    fireEvent.click(
      screen.getByRole('button', { name: /beforeCreate/ }),
    );
    expect(
      screen.queryByRole('button', { name: t('Open plugin details') }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Demo@1\.0\.0/ }));
    expect(onSelectPlugin).toHaveBeenCalledWith('demo');
  });

  it('按搜索词过滤节点并保留邻居', () => {
    renderGraph();
    fireEvent.change(
      screen.getByPlaceholderText(t('Search plugins, hooks or rules')),
      { target: { value: 'Other@' } },
    );
    expect(
      screen.queryByRole('button', { name: /Demo@1\.0\.0/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Other@1\.0\.0/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /r2/ })).toBeInTheDocument();
  });

  it('按节点类型过滤', () => {
    renderGraph();
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'rule' },
    });
    expect(
      screen.queryByRole('button', { name: /Demo@1\.0\.0/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /r1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /r2/ })).toBeInTheDocument();
  });

  it('无节点且搜索无结果时展示空态', () => {
    renderGraph({ nodes: [], edges: [] });
    expect(screen.getByText(t('No call graph data'))).toBeInTheDocument();
  });

  it('搜索无结果时保留搜索框并展示提示', () => {
    renderGraph();
    fireEvent.change(
      screen.getByPlaceholderText(t('Search plugins, hooks or rules')),
      { target: { value: 'missing' } },
    );
    expect(screen.getByText(t('No matching nodes'))).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(t('Search plugins, hooks or rules')),
    ).toBeInTheDocument();
  });
});
