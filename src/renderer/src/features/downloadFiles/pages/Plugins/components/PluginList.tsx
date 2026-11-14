import { t } from '../../../i18n';
import React from 'react';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import { DownloaderSwitch } from '../../../components/ui/Form';
import {
  ListHeader,
  ListPanel,
  ListRow,
  ListScroll,
  RowMeta,
  RowTitle,
  SelectArea,
} from '../styles';

/** 插件列表属性 */
export interface PluginListProps {
  /** 插件列表 */
  plugins: DownloadPluginDescriptor[];
  /** 当前选中插件 */
  activeId?: string;
  /** 正在操作的插件 */
  busyId: string | null;
  /** 选择插件 */
  onSelect: (pluginId: string) => void;
  /** 启用或停用插件 */
  onToggle: (plugin: DownloadPluginDescriptor, enabled: boolean) => void;
}

/**
 * 插件列表
 * @param props 列表属性
 * @returns 插件列表元素
 */
export const PluginList: React.FC<PluginListProps> = ({
  plugins,
  activeId,
  busyId,
  onSelect,
  onToggle,
}: PluginListProps) => (
  <ListPanel>
    <ListHeader>
      <span>{t("Installed plugins")}</span>
      <span>{plugins.length} {t("items")}</span>
    </ListHeader>
    <ListScroll>
      {plugins.map((plugin) => (
        <ListRow
          key={plugin.manifest.id}
          $active={plugin.manifest.id === activeId}
        >
          <SelectArea
            type="button"
            onClick={() => onSelect(plugin.manifest.id)}
          >
            <RowTitle>{plugin.manifest.name}</RowTitle>
            <RowMeta>
              {plugin.manifest.builtin ? t("Built-in") : t("External")} · v
              {plugin.manifest.version} · {plugin.manifest.hooks.length}{' '}
              {t("hooks")}
            </RowMeta>
          </SelectArea>
          <DownloaderSwitch
            checked={plugin.enabled}
            disabled={busyId === plugin.manifest.id}
            ariaLabel={t("Enable {0}", { "0": plugin.manifest.name })}
            onChange={(checked) => onToggle(plugin, checked)}
          />
        </ListRow>
      ))}
    </ListScroll>
  </ListPanel>
);
