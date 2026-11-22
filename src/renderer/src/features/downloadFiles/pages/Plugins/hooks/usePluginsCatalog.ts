import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { t } from '../../../i18n';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import type { DownloadPluginDiagnosticsItem } from '../../../../../../../main/utils/downloadPlugins/external';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginsQueryController } from './usePluginsQuery';
import {
  usePluginsOrdering,
  type PluginsOrderingController,
} from './usePluginsOrdering';
import {
  matchesPluginSearch,
  resolveUnavailablePlugins,
  type UnavailablePluginEntry,
} from '../utils/pluginList';

/** 页面标签 */
export type PluginsTab = 'installed' | 'graph';

/** 插件目录控制结果 */
export interface PluginsCatalogController extends PluginsOrderingController {
  /** 当前页面标签 */
  tab: PluginsTab;
  /** 页面标签项 */
  tabItems: Array<{ key: string; label: string }>;
  /** 切换页面标签 */
  changeTab: (key: string) => void;
  /** 过滤后的插件列表 */
  filteredPlugins: DownloadPluginDescriptor[];
  /** 当前选中的插件 */
  active?: DownloadPluginDescriptor;
  /** 已启用插件数量 */
  enabledCount: number;
  /** 当前插件诊断信息 */
  activeDiagnostics?: DownloadPluginDiagnosticsItem;
  /** 不可用插件 */
  unavailablePlugins: UnavailablePluginEntry[];
  /** 调用图节点 */
  graphNodes: NonNullable<PluginsQueryController['diagnostics']>['nodes'];
  /** 调用图边 */
  graphEdges: NonNullable<PluginsQueryController['diagnostics']>['edges'];
  /** 插件搜索词 */
  searchQuery: string;
  /** 更新插件搜索词 */
  setSearchQuery: (value: string) => void;
  /** 搜索生效时是否禁止调整顺序 */
  reorderDisabled: boolean;
  /** 选择插件 */
  selectPlugin: (pluginId: string) => void;
  /** 从调用图打开插件详情 */
  openGraphPlugin: (pluginId: string) => void;
  /** 从市场打开插件详情 */
  openDetail: (pluginId: string) => void;
}

/**
 * 汇总插件目录的排序、过滤、选中与深链状态
 * @param query 查询控制结果
 * @returns 目录控制结果
 */
export const usePluginsCatalog = (
  query: PluginsQueryController,
): PluginsCatalogController => {
  const { pluginId, openPluginDetail } = useDownloadCenterNav();
  const handledPluginId = useRef<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<PluginsTab>('installed');
  const [searchQuery, setSearchQuery] = useState('');
  // 排序与钩子排序控制
  const ordering = usePluginsOrdering(query);
  const sortedPlugins = ordering.sortedPlugins;
  // 搜索生效时禁止调整顺序
  const reorderDisabled = searchQuery.trim().length > 0;
  // 过滤后的插件列表
  const filteredPlugins = useMemo(
    () =>
      sortedPlugins.filter((plugin) =>
        matchesPluginSearch(searchQuery, {
          id: plugin.manifest.id,
          name: plugin.manifest.name,
          description: plugin.manifest.description,
        }),
      ),
    [searchQuery, sortedPlugins],
  );
  // 当前选中的插件
  const active = useMemo(
    () =>
      sortedPlugins.find((plugin) => plugin.manifest.id === activeId) ??
      sortedPlugins[0],
    [activeId, sortedPlugins],
  );
  // 已启用插件数量
  const enabledCount = useMemo(
    () => query.plugins.filter((plugin) => plugin.enabled).length,
    [query.plugins],
  );
  // 当前插件诊断信息
  const activeDiagnostics = useMemo(
    () =>
      query.diagnostics?.plugins.find(
        (item) => item.id === active?.manifest.id,
      ),
    [active, query.diagnostics],
  );
  // 不可用插件
  const unavailablePlugins = useMemo(
    () =>
      query.listPending
        ? []
        : resolveUnavailablePlugins(
            query.plugins,
            query.diagnostics?.plugins,
          ),
    [query.diagnostics?.plugins, query.listPending, query.plugins],
  );
  // 调用图节点
  const graphNodes = useMemo(
    () => query.diagnostics?.nodes ?? [],
    [query.diagnostics],
  );
  // 调用图边
  const graphEdges = useMemo(
    () => query.diagnostics?.edges ?? [],
    [query.diagnostics],
  );

  // 消费导航中的插件深链，非法标识回退到插件列表
  useEffect(() => {
    if (!pluginId) {
      handledPluginId.current = null;
      return;
    }
    if (handledPluginId.current === pluginId) {
      return;
    }
    if (query.listLoading && query.plugins.length === 0) {
      return;
    }
    handledPluginId.current = pluginId;
    const exists = query.plugins.some(
      (plugin) => plugin.manifest.id === pluginId,
    );
    setActiveId(exists ? pluginId : null);
  }, [pluginId, query.listLoading, query.plugins]);

  // 页面标签项
  const tabItems = useMemo(
    () => [
      { key: 'installed', label: t('Installed plugins') },
      { key: 'graph', label: t('Call graph') },
    ],
    [],
  );

  /** 切换页面标签 */
  const changeTab = useCallback((key: string) => {
    setTab(key === 'graph' ? 'graph' : 'installed');
  }, []);

  /** 选择插件 */
  const selectPlugin = useCallback((nextId: string) => {
    setActiveId(nextId);
  }, []);

  /** 从调用图打开插件详情 */
  const openGraphPlugin = useCallback((nextId: string) => {
    setActiveId(nextId);
    setTab('installed');
  }, []);

  /** 从市场打开插件详情 */
  const openDetail = useCallback(
    (nextId: string) => {
      openPluginDetail(nextId);
    },
    [openPluginDetail],
  );

  return {
    ...ordering,
    tab,
    tabItems,
    changeTab,
    filteredPlugins,
    active,
    enabledCount,
    activeDiagnostics,
    unavailablePlugins,
    graphNodes,
    graphEdges,
    searchQuery,
    setSearchQuery,
    reorderDisabled,
    selectPlugin,
    openGraphPlugin,
    openDetail,
  };
};
