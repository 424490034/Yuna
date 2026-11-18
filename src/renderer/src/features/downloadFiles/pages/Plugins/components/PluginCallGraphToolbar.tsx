import { t } from '../../../i18n';
import React from 'react';
import { DownloaderInput, DownloaderSelect } from '../../../components/ui/Form';
import type { CallGraphKind } from '../utils/callGraph';
import {
  GraphHint,
  GraphLegend,
  GraphSearch,
  GraphToolbar,
  LegendItem,
  LegendSwatch,
} from '../callGraphStyles';

/** 调用图工具栏属性 */
export interface PluginCallGraphToolbarProps {
  /** 搜索词 */
  query: string;
  /** 更新搜索词 */
  onQueryChange: (value: string) => void;
  /** 节点类型筛选 */
  kind: CallGraphKind | 'all';
  /** 节点类型选项 */
  kindOptions: Array<{ label: string; value: string }>;
  /** 更新节点类型 */
  onKindChange: (value: string) => void;
  /** 可见节点数 */
  visibleCount: number;
  /** 全部节点数 */
  totalCount: number;
  /** 边关系类型 */
  relationLabels: string[];
}

/**
 * 插件调用图工具栏
 * @param props 工具栏属性
 * @returns 工具栏元素
 */
export const PluginCallGraphToolbar: React.FC<PluginCallGraphToolbarProps> = ({
  query,
  onQueryChange,
  kind,
  kindOptions,
  onKindChange,
  visibleCount,
  totalCount,
  relationLabels,
}: PluginCallGraphToolbarProps) => (
  <GraphToolbar>
    <GraphSearch>
      <DownloaderInput
        value={query}
        placeholder={t('Search plugins, hooks or rules')}
        onChange={(event) => onQueryChange(event.target.value)}
      />
    </GraphSearch>
    <DownloaderSelect
      value={kind}
      options={kindOptions}
      onChange={(event) => onKindChange(event.target.value)}
    />
    <GraphLegend>
      <LegendItem>
        <LegendSwatch $kind="hook" />
        {t('Hook')}
      </LegendItem>
      <LegendItem>
        <LegendSwatch $kind="plugin" />
        {t('Plugin')}
      </LegendItem>
      <LegendItem>
        <LegendSwatch $kind="rule" />
        {t('Rule')}
      </LegendItem>
    </GraphLegend>
    <GraphHint>
      {t('{0} of {1} nodes', {
        '0': visibleCount,
        '1': totalCount,
      })}
    </GraphHint>
    {relationLabels.length > 0 ? (
      <GraphHint>
        {t('Relations: {0}', { '0': relationLabels.join(', ') })}
      </GraphHint>
    ) : null}
  </GraphToolbar>
);
