import { t } from '../../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
} from '../../../../../../../main/utils/downloadPlugins/external';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  filterCallGraph,
  layoutCallGraph,
  resolvePluginIdFromNode,
  type CallGraphKind,
} from '../utils/callGraph';
import { PluginCallGraphCanvas } from './PluginCallGraphCanvas';
import { PluginCallGraphToolbar } from './PluginCallGraphToolbar';
import {
  CallGraphSection,
  GraphActions,
  GraphEmpty,
  GraphHeader,
  GraphHint,
  GraphSelection,
  GraphTitle,
  GraphTitleBlock,
  GraphViewport,
} from '../callGraphStyles';

/** 调用图属性 */
export interface PluginCallGraphProps {
  /** 节点 */
  nodes: DownloadPluginGraphNode[];
  /** 边 */
  edges: DownloadPluginGraphEdge[];
  /** 是否加载中 */
  loading: boolean;
  /** 加载错误 */
  error?: string;
  /** 当前活跃插件 */
  activePluginId?: string;
  /** 选择插件 */
  onSelectPlugin: (pluginId: string) => void;
  /** 打开插件详情 */
  onOpenPlugin: (pluginId: string) => void;
  /** 刷新诊断 */
  onRefresh: () => void;
}

/** 解析节点类型 */
const resolveKind = (value: string): CallGraphKind | 'all' => {
  if (value === 'hook' || value === 'plugin' || value === 'rule') {
    return value;
  }
  return 'all';
};

/**
 * 插件调用图
 * @param props 调用图属性
 * @returns 调用图元素
 */
export const PluginCallGraph: React.FC<PluginCallGraphProps> = ({
  nodes,
  edges,
  loading,
  error,
  activePluginId,
  onSelectPlugin,
  onOpenPlugin,
  onRefresh,
}: PluginCallGraphProps) => {
  /** 搜索词 */
  const [query, setQuery] = useState('');
  /** 节点类型筛选 */
  const [kind, setKind] = useState<CallGraphKind | 'all'>('all');
  /** 选中节点 */
  const [selectedId, setSelectedId] = useState<string | null>(null);

  /** 同步活跃插件到选中节点 */
  useEffect(() => {
    setSelectedId(activePluginId ? `plugin:${activePluginId}` : null);
  }, [activePluginId]);

  /** 节点类型选项 */
  const kindOptions = useMemo(
    () => [
      { label: t('All node kinds'), value: 'all' },
      { label: t('Hook'), value: 'hook' },
      { label: t('Plugin'), value: 'plugin' },
      { label: t('Rule'), value: 'rule' },
    ],
    [],
  );

  /** 节点类型名称 */
  const kindLabels = useMemo<Record<CallGraphKind, string>>(
    () => ({ hook: t('Hook'), plugin: t('Plugin'), rule: t('Rule') }),
    [],
  );

  /** 过滤后的视图 */
  const view = useMemo(
    () => filterCallGraph(nodes, edges, { query, kind }),
    [edges, kind, nodes, query],
  );

  /** 布局结果 */
  const layout = useMemo(() => layoutCallGraph(view.nodes), [view.nodes]);

  /** 边关系类型 */
  const relationLabels = useMemo(
    () => [...new Set(edges.map((edge) => edge.label))].sort(),
    [edges],
  );

  /** 选中节点 */
  const selectedNode = useMemo(
    () => view.nodes.find((node) => node.id === selectedId) ?? null,
    [selectedId, view.nodes],
  );

  /** 选中节点对应的插件标识 */
  const selectedPluginId = useMemo(
    () => resolvePluginIdFromNode(selectedId),
    [selectedId],
  );

  /** 选择节点 */
  const handleSelectNode = useCallback(
    (node: DownloadPluginGraphNode) => {
      setSelectedId(node.id);
      const pluginId = resolvePluginIdFromNode(node.id);
      if (pluginId) {
        onSelectPlugin(pluginId);
      }
    },
    [onSelectPlugin],
  );

  /** 更新搜索词 */
  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
  }, []);

  /** 更新节点类型 */
  const handleKindChange = useCallback((value: string) => {
    setKind(resolveKind(value));
  }, []);

  /** 空态文本 */
  const emptyText = useMemo(() => {
    if (loading) {
      return t('Loading call graph');
    }
    if (error) {
      return error;
    }
    if (nodes.length === 0) {
      return t('No call graph data');
    }
    return t('No matching nodes');
  }, [error, loading, nodes.length]);

  /** 是否展示整体空态 */
  const showEmpty = nodes.length === 0;

  return (
    <CallGraphSection>
      <GraphHeader>
        <GraphTitleBlock>
          <GraphTitle>{t('Plugin call graph')}</GraphTitle>
          <GraphHint>
            {t(
              'Trace how download hooks invoke plugins and which rules each plugin contributes.',
            )}
          </GraphHint>
        </GraphTitleBlock>
        <GraphActions>
          <DownloaderButton
            variant="outline"
            size="sm"
            loading={loading}
            onClick={onRefresh}
          >
            {t('Refresh diagnostics')}
          </DownloaderButton>
        </GraphActions>
      </GraphHeader>
      {showEmpty ? (
        <GraphViewport>
          <GraphEmpty>{emptyText}</GraphEmpty>
        </GraphViewport>
      ) : (
        <>
          <PluginCallGraphToolbar
            query={query}
            onQueryChange={handleQueryChange}
            kind={kind}
            kindOptions={kindOptions}
            onKindChange={handleKindChange}
            visibleCount={view.nodes.length}
            totalCount={nodes.length}
            relationLabels={relationLabels}
          />
          <PluginCallGraphCanvas
            view={view}
            layout={layout}
            selectedId={selectedId}
            kindLabels={kindLabels}
            onSelectNode={handleSelectNode}
            emptyText={emptyText}
          />
          {selectedNode ? (
            <GraphSelection>
              <span>
                {kindLabels[selectedNode.kind]} · {selectedNode.label}
              </span>
              {selectedPluginId ? (
                <DownloaderButton
                  variant="outline"
                  size="xs"
                  onClick={() => onOpenPlugin(selectedPluginId)}
                >
                  {t('Open plugin details')}
                </DownloaderButton>
              ) : null}
            </GraphSelection>
          ) : null}
        </>
      )}
    </CallGraphSection>
  );
};
