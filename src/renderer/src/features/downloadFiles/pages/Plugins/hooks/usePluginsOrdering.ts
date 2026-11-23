import { useCallback, useState } from 'react';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginsQueryController } from './usePluginsQuery';
import {
  usePluginOrder,
  type PluginMoveDirection,
} from './usePluginOrder';
import {
  usePluginHookRank,
  type PluginHookRankControls,
} from './usePluginHookRank';

/** 插件排序控制 */
export interface PluginsOrderController {
  /** 移动插件顺序 */
  move: (pluginId: string, direction: PluginMoveDirection) => void;
  /** 判断能否移动 */
  canMove: (pluginId: string, direction: PluginMoveDirection) => boolean;
  /** 重置插件顺序 */
  reset: () => void;
  /** 是否正在保存 */
  saving: boolean;
  /** 保存错误 */
  error: string | null;
  /** 是否已成功保存 */
  saved: boolean;
}

/** 插件排序与钩子排序控制结果 */
export interface PluginsOrderingController {
  /** 排序后的插件列表 */
  sortedPlugins: DownloadPluginDescriptor[];
  /** 排序控制 */
  order: PluginsOrderController;
  /** 钩子排序控制 */
  hookRank: PluginHookRankControls;
  /** 钩子排序编辑器是否打开 */
  hookRankOpen: boolean;
  /** 打开钩子排序编辑器 */
  openHookRank: () => void;
  /** 关闭钩子排序编辑器 */
  closeHookRank: () => void;
}

/**
 * 管理插件全局排序与按钩子排序
 * @param query 查询控制结果
 * @returns 排序控制结果
 */
export const usePluginsOrdering = (
  query: PluginsQueryController,
): PluginsOrderingController => {
  const [hookRankOpen, setHookRankOpen] = useState(false);
  // 插件顺序与持久化控制
  const orderControls = usePluginOrder({
    plugins: query.plugins,
    serverSettings: query.order,
  });
  // 按钩子的插件排序控制
  const hookRank = usePluginHookRank({
    plugins: query.plugins,
    settings: orderControls.settings,
  });
  // 排序动作
  const moveOrder = orderControls.move;
  const resetOrder = orderControls.reset;
  // 清理钩子排序反馈
  const clearHookRankFeedback = hookRank.clearFeedback;

  /** 移动插件顺序 */
  const movePlugin = useCallback(
    (nextId: string, direction: PluginMoveDirection) => {
      void moveOrder(nextId, direction);
    },
    [moveOrder],
  );

  /** 重置插件顺序 */
  const resetPluginOrder = useCallback(() => {
    void resetOrder();
  }, [resetOrder]);

  /** 打开钩子排序编辑器 */
  const openHookRank = useCallback(() => {
    clearHookRankFeedback();
    setHookRankOpen(true);
  }, [clearHookRankFeedback]);

  /** 关闭钩子排序编辑器 */
  const closeHookRank = useCallback(() => {
    setHookRankOpen(false);
  }, []);

  return {
    sortedPlugins: orderControls.plugins,
    order: {
      move: movePlugin,
      canMove: orderControls.canMove,
      reset: resetPluginOrder,
      saving: orderControls.saving,
      error: orderControls.error,
      saved: orderControls.saved,
    },
    hookRank,
    hookRankOpen,
    openHookRank,
    closeHookRank,
  };
};
