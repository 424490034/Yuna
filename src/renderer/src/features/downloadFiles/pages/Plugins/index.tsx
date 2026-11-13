import { t } from '../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderEmpty, Spinner } from '../../components/ui/Feedback';
import { useMessage } from '../../../../hooks/useMessage';
import {
  useDownloadPluginsList,
  useToggleDownloadPlugin,
  useUpdateDownloadPluginConfig,
} from '../../../../apis/aria2/plugins';
import type {
  DownloadPluginConfig,
  DownloadPluginDescriptor,
} from '../../../../../../main/utils/downloadPlugins/types';
import { PluginDetail } from './components/PluginDetail';
import { PluginList } from './components/PluginList';
import { PageLayout } from './styles';

/**
 * 下载插件页
 * @returns 插件页元素
 */
export const PluginsPage: React.FC = () => {
  const [listResult, refetch] = useDownloadPluginsList();
  const [, togglePlugin] = useToggleDownloadPlugin();
  const [, updateConfig] = useUpdateDownloadPluginConfig();
  const message = useMessage();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const plugins = useMemo(
    () => listResult.data?.plugins ?? [],
    [listResult.data],
  );
  const active = useMemo(
    () =>
      plugins.find((plugin) => plugin.manifest.id === activeId) ??
      plugins[0],
    [activeId, plugins],
  );
  const enabledCount = useMemo(
    () => plugins.filter((plugin) => plugin.enabled).length,
    [plugins],
  );

  /**
   * 选择插件
   * @param pluginId 插件标识
   */
  const handleSelect = useCallback((pluginId: string) => {
    setActiveId(pluginId);
  }, []);

  /**
   * 启用或停用插件
   * @param plugin 插件描述
   * @param enabled 是否启用
   */
  const handleToggle = useCallback(
    async (plugin: DownloadPluginDescriptor, enabled: boolean) => {
      setBusyId(plugin.manifest.id);
      try {
        await togglePlugin({
          data: { id: plugin.manifest.id, enabled },
        });
        await refetch();
        message.success(enabled ? t("Plugin enabled") : t("Plugin disabled"));
      } catch (error) {
        message.error(
          (error as Error).message ||
            (enabled ? t("Failed to enable plugin") : t("Failed to disable plugin")),
        );
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, togglePlugin],
  );

  /**
   * 保存插件配置
   * @param plugin 插件描述
   * @param config 配置
   */
  const handleSaveConfig = useCallback(
    async (plugin: DownloadPluginDescriptor, config: DownloadPluginConfig) => {
      setBusyId(plugin.manifest.id);
      try {
        await updateConfig({
          data: { id: plugin.manifest.id, patch: config },
        });
        await refetch();
        message.success(t("Configuration saved"));
      } catch (error) {
        message.error((error as Error).message || t("Failed to save configuration"));
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, updateConfig],
  );

  return (
    <PanelShell
      title={t("Plugins")}
      footer={
        <span>
          {t("Total")} {plugins.length} {t("plugins ·")} {enabledCount} {t("enabled")}
        </span>
      }
    >
      {listResult.loading && plugins.length === 0 ? (
        <Spinner $size={16} />
      ) : plugins.length === 0 ? (
        <DownloaderEmpty
          title={t("No plugins")}
          description={t("Built-in plugins appear here after loading")}
        />
      ) : (
        <PageLayout>
          <PluginList
            plugins={plugins}
            activeId={active?.manifest.id}
            busyId={busyId}
            onSelect={handleSelect}
            onToggle={handleToggle}
          />
          {active ? (
            <PluginDetail
              key={active.manifest.id}
              plugin={active}
              busy={busyId === active.manifest.id}
              onToggle={handleToggle}
              onSaveConfig={handleSaveConfig}
            />
          ) : null}
        </PageLayout>
      )}
    </PanelShell>
  );
};
