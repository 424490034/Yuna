import { useCallback, useMemo, useState } from 'react';
import { t } from '../../../i18n';
import { useUpdateDownloadPluginOrder } from '../../../../../apis/aria2/plugins';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginOrderSettings } from '../../../../../../../main/utils/downloadPlugins/orderTypes';
import type { UpdateDownloadPluginOrderRequest } from '../../../../../../../main/utils/nodeServer/server/aria2/plugins/order';
import { applyPluginOrder } from '../utils/pluginList';

/** 移动方向 */
export type PluginMoveDirection = -1 | 1;

/** 插件排序控制参数 */
interface UsePluginOrderOptions {
  /** 插件列表 */
  plugins: readonly DownloadPluginDescriptor[];
  /** 服务端排序设置 */
  serverSettings?: DownloadPluginOrderSettings;
}

/** 插件排序控制结果 */
export interface PluginOrderControls {
  /** 排序后的插件列表 */
  plugins: DownloadPluginDescriptor[];
  /** 当前排序设置 */
  settings?: DownloadPluginOrderSettings;
  /** 是否正在保存 */
  saving: boolean;
  /** 保存错误 */
  error: string | null;
  /** 是否已成功保存 */
  saved: boolean;
  /** 移动插件 */
  move: (pluginId: string, direction: PluginMoveDirection) => Promise<void>;
  /** 判断能否移动 */
  canMove: (pluginId: string, direction: PluginMoveDirection) => boolean;
  /** 重置为默认顺序 */
  reset: () => Promise<void>;
}

/**
 * 管理插件排序与持久化
 * @param options 参数
 * @returns 排序控制结果
 */
export const usePluginOrder = ({
  plugins,
  serverSettings,
}: UsePluginOrderOptions): PluginOrderControls => {
  const [, updateOrder] = useUpdateDownloadPluginOrder();
  const [localSettings, setLocalSettings] =
    useState<DownloadPluginOrderSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const settings = localSettings ?? serverSettings;
  const orderedPlugins = useMemo(
    () => applyPluginOrder(plugins, settings?.order),
    [plugins, settings?.order],
  );

  /** 提交排序变更 */
  const submit = useCallback(
    async (payload: UpdateDownloadPluginOrderRequest) => {
      setSaving(true);
      setError(null);
      setSaved(false);
      try {
        const response = await updateOrder({ data: payload });
        setLocalSettings(response.data.settings);
        setSaved(true);
      } catch (cause) {
        setError(
          (cause as Error).message || t('Failed to save plugin order'),
        );
      } finally {
        setSaving(false);
      }
    },
    [updateOrder],
  );

  /** 计算目标位置 */
  const resolveTarget = useCallback(
    (pluginId: string, direction: PluginMoveDirection): number => {
      const ids = orderedPlugins.map((plugin) => plugin.manifest.id);
      const index = ids.indexOf(pluginId);
      if (index < 0) {
        return -1;
      }
      const target = index + direction;
      return target >= 0 && target < ids.length ? target : -1;
    },
    [orderedPlugins],
  );

  /** 移动插件 */
  const move = useCallback(
    async (pluginId: string, direction: PluginMoveDirection) => {
      if (saving) {
        return;
      }
      const target = resolveTarget(pluginId, direction);
      if (target < 0) {
        return;
      }
      const ids = orderedPlugins.map((plugin) => plugin.manifest.id);
      const index = ids.indexOf(pluginId);
      const next = [...ids];
      [next[index], next[target]] = [next[target], next[index]];
      await submit({ action: 'set', order: next });
    },
    [orderedPlugins, resolveTarget, saving, submit],
  );

  /** 判断能否移动 */
  const canMove = useCallback(
    (pluginId: string, direction: PluginMoveDirection): boolean =>
      !saving && resolveTarget(pluginId, direction) >= 0,
    [resolveTarget, saving],
  );

  /** 重置排序 */
  const reset = useCallback(async () => {
    if (saving) {
      return;
    }
    await submit({ action: 'reset' });
  }, [saving, submit]);

  return {
    plugins: orderedPlugins,
    settings,
    saving,
    error,
    saved,
    move,
    canMove,
    reset,
  };
};
