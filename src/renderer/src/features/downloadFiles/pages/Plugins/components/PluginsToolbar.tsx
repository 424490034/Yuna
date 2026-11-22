import React from 'react';
import { t } from '../../../i18n';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderInput } from '../../../components/ui/Form';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginGrantsMap } from '../../../../../../../main/utils/downloadPlugins/types';
import { PageToolbar, SearchField } from '../styles';
import { PluginPackageActions } from './PluginPackageActions';

/** 插件工具栏参数 */
export interface PluginsToolbarProps {
  /** 插件搜索词 */
  searchQuery: string;
  /** 更新插件搜索词 */
  onSearchChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  /** 打开钩子排序编辑器 */
  onOpenHookRank: () => void;
  /** 当前选中的插件 */
  active?: DownloadPluginDescriptor;
  /** 包操作是否进行中 */
  packageBusy: boolean;
  /** 安装外部插件 */
  onInstall: (
    sourcePath: string,
    confirm?: boolean,
    grants?: PluginGrantsMap,
  ) => Promise<void>;
  /** 更新外部插件 */
  onUpdate: (
    id: string,
    sourcePath: string,
    confirm?: boolean,
    grants?: PluginGrantsMap,
  ) => Promise<void>;
  /** 卸载外部插件 */
  onUninstall: (id: string) => Promise<void>;
}

/**
 * 插件页搜索与包操作工具栏
 * @param props 工具栏参数
 * @returns 工具栏元素
 */
export const PluginsToolbar: React.FC<PluginsToolbarProps> = ({
  searchQuery,
  onSearchChange,
  onOpenHookRank,
  active,
  packageBusy,
  onInstall,
  onUpdate,
  onUninstall,
}: PluginsToolbarProps) => (
  <PageToolbar>
    <SearchField>
      <DownloaderInput
        value={searchQuery}
        aria-label={t('Search plugins')}
        placeholder={t('Search plugins by name, id, description or tags')}
        onChange={onSearchChange}
      />
    </SearchField>
    <DownloaderButton variant="outline" size="sm" onClick={onOpenHookRank}>
      {t('Edit hook ranks')}
    </DownloaderButton>
    <PluginPackageActions
      plugin={active}
      busy={packageBusy}
      onInstall={onInstall}
      onUpdate={onUpdate}
      onUninstall={onUninstall}
    />
  </PageToolbar>
);
