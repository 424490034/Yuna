import { useCallback, useState } from 'react';
import { t } from '../../../i18n';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useToggleDownloadPlugin,
  useUpdateDownloadPluginConfig,
  useUpdateDownloadPluginPermissions,
} from '../../../../../apis/aria2/plugins';
import type {
  DownloadPluginConfig,
  DownloadPluginDescriptor,
  PluginGrantsMap,
} from '../../../../../../../main/utils/downloadPlugins/types';

/** 插件操作控制参数 */
interface UsePluginOperationsOptions {
  /** 刷新插件列表 */
  refetch: () => Promise<unknown>;
}

/** 插件操作控制结果 */
export interface PluginOperationsController {
  /** 正在操作的插件标识 */
  busyId: string | null;
  /** 启用或停用插件 */
  toggle: (
    plugin: DownloadPluginDescriptor,
    enabled: boolean,
  ) => Promise<void>;
  /** 保存插件配置 */
  saveConfig: (
    plugin: DownloadPluginDescriptor,
    config: DownloadPluginConfig,
  ) => Promise<void>;
  /** 更新插件可选权限授予 */
  updateGrants: (
    plugin: DownloadPluginDescriptor,
    patch: PluginGrantsMap,
  ) => Promise<void>;
}

/**
 * 管理插件的启用、配置与权限操作
 * @param options 参数
 * @returns 插件操作控制结果
 */
export const usePluginOperations = ({
  refetch,
}: UsePluginOperationsOptions): PluginOperationsController => {
  const [, togglePlugin] = useToggleDownloadPlugin();
  const [, updateConfig] = useUpdateDownloadPluginConfig();
  const [, updatePermissions] = useUpdateDownloadPluginPermissions();
  const message = useMessage();
  const [busyId, setBusyId] = useState<string | null>(null);

  /**
   * 启用或停用插件
   * @param plugin 插件描述
   * @param enabled 是否启用
   */
  const toggle = useCallback(
    async (plugin: DownloadPluginDescriptor, enabled: boolean) => {
      setBusyId(plugin.manifest.id);
      try {
        await togglePlugin({
          data: { id: plugin.manifest.id, enabled },
        });
        await refetch();
        message.success(enabled ? t('Plugin enabled') : t('Plugin disabled'));
      } catch (error) {
        message.error(
          (error as Error).message ||
            (enabled
              ? t('Failed to enable plugin')
              : t('Failed to disable plugin')),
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
  const saveConfig = useCallback(
    async (plugin: DownloadPluginDescriptor, config: DownloadPluginConfig) => {
      setBusyId(plugin.manifest.id);
      try {
        await updateConfig({
          data: { id: plugin.manifest.id, patch: config },
        });
        await refetch();
        message.success(t('Configuration saved'));
      } catch (error) {
        message.error(
          (error as Error).message || t('Failed to save configuration'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, updateConfig],
  );

  /** 更新插件可选权限授予 */
  const updateGrants = useCallback(
    async (plugin: DownloadPluginDescriptor, patch: PluginGrantsMap) => {
      setBusyId(plugin.manifest.id);
      try {
        await updatePermissions({
          data: {
            id: plugin.manifest.id,
            action: 'update',
            grants: patch,
          },
        });
        await refetch();
        message.success(t('Plugin permissions updated'));
      } catch (error) {
        message.error(
          (error as Error).message || t('Failed to update plugin permissions'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [message, refetch, updatePermissions],
  );

  return { busyId, toggle, saveConfig, updateGrants };
};
