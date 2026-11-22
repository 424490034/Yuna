import { useCallback, useMemo, useState } from 'react';
import { t } from '../../../i18n';
import { useSetDownloadPluginHookRank } from '../../../../../apis/aria2/plugins';
import type {
  DownloadPluginDescriptor,
  DownloadPluginHookName,
  DownloadPluginHookRanks,
  DownloadPluginOrderSettings,
} from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginMoveDirection } from './usePluginOrder';
import {
  PLUGIN_HOOK_NAMES,
  applyDraftOrder,
  areIdOrdersEqual,
  isPluginHookName,
  moveIdInOrder,
  resolveHookRankPlugins,
} from '../utils/hookRank';

/** 钩子排序控制参数 */
interface UsePluginHookRankOptions {
  /** 插件列表 */
  plugins: readonly DownloadPluginDescriptor[];
  /** 服务端排序设置 */
  settings?: DownloadPluginOrderSettings;
}

/** 钩子排序草稿 */
interface HookRankDraft {
  /** 草稿所属钩子 */
  hook: DownloadPluginHookName;
  /** 草稿插件顺序 */
  ids: string[];
}

/** 钩子排序控制结果 */
export interface PluginHookRankControls {
  /** 当前钩子 */
  hook: DownloadPluginHookName;
  /** 钩子选项 */
  hookOptions: Array<{ label: string; value: string }>;
  /** 当前钩子适用的插件 */
  plugins: DownloadPluginDescriptor[];
  /** 已显式排序的插件标识 */
  rankedIds: ReadonlySet<string>;
  /** 是否正在保存 */
  saving: boolean;
  /** 保存错误 */
  error: string | null;
  /** 是否已成功保存 */
  saved: boolean;
  /** 是否存在未保存的草稿顺序 */
  dirty: boolean;
  /** 切换钩子 */
  selectHook: (value: string) => void;
  /** 移动插件 */
  move: (pluginId: string, direction: PluginMoveDirection) => void;
  /** 判断能否移动 */
  canMove: (pluginId: string, direction: PluginMoveDirection) => boolean;
  /** 保存当前钩子排序 */
  save: () => Promise<void>;
  /** 重置当前钩子排序 */
  reset: () => Promise<void>;
  /** 清理保存反馈 */
  clearFeedback: () => void;
}

/**
 * 管理按钩子的插件排序与持久化
 * @param options 参数
 * @returns 钩子排序控制结果
 */
export const usePluginHookRank = ({
  plugins,
  settings,
}: UsePluginHookRankOptions): PluginHookRankControls => {
  const [, setHookRank] = useSetDownloadPluginHookRank();
  const [hook, setHook] = useState<DownloadPluginHookName>(
    PLUGIN_HOOK_NAMES[0],
  );
  const [draft, setDraft] = useState<HookRankDraft | null>(null);
  const [localRanks, setLocalRanks] =
    useState<DownloadPluginHookRanks | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const hookRanks = useMemo(
    () => localRanks ?? settings?.hookRanks ?? {},
    [localRanks, settings?.hookRanks],
  );
  const globalOrder = settings?.order;
  const resolution = useMemo(
    () =>
      resolveHookRankPlugins({
        plugins,
        hook,
        hookRank: hookRanks[hook],
        globalOrder,
      }),
    [globalOrder, hook, hookRanks, plugins],
  );
  const draftIds = draft?.hook === hook ? draft.ids : null;
  const orderedPlugins = useMemo(
    () => applyDraftOrder(resolution.plugins, draftIds),
    [draftIds, resolution.plugins],
  );
  const orderedIds = useMemo(
    () => orderedPlugins.map((plugin) => plugin.manifest.id),
    [orderedPlugins],
  );
  const serverIds = useMemo(
    () => resolution.plugins.map((plugin) => plugin.manifest.id),
    [resolution.plugins],
  );
  const dirty = useMemo(
    () => Boolean(draftIds) && !areIdOrdersEqual(orderedIds, serverIds),
    [draftIds, orderedIds, serverIds],
  );
  const hookOptions = useMemo(
    () =>
      PLUGIN_HOOK_NAMES.map((name) => ({ label: name, value: name })),
    [],
  );

  /** 提交钩子排序 */
  const submit = useCallback(
    async (hookOrder: string[]) => {
      setSaving(true);
      setError(null);
      setSaved(false);
      try {
        const response = await setHookRank({
          data: { action: 'set-hook', hook, hookOrder },
        });
        setLocalRanks(response.data.settings.hookRanks);
        setDraft(null);
        setSaved(true);
      } catch (cause) {
        setError(
          (cause as Error).message || t('Failed to save hook rank'),
        );
      } finally {
        setSaving(false);
      }
    },
    [hook, setHookRank],
  );

  /** 切换钩子并丢弃其他钩子的草稿 */
  const selectHook = useCallback((value: string) => {
    if (!isPluginHookName(value)) {
      return;
    }
    setHook(value);
    setDraft(null);
    setError(null);
    setSaved(false);
  }, []);

  /** 在草稿顺序中移动插件 */
  const move = useCallback(
    (pluginId: string, direction: PluginMoveDirection) => {
      if (saving) {
        return;
      }
      const next = moveIdInOrder(orderedIds, pluginId, direction);
      if (!next) {
        return;
      }
      setDraft({ hook, ids: next });
      setError(null);
      setSaved(false);
    },
    [hook, orderedIds, saving],
  );

  /** 判断插件能否移动 */
  const canMove = useCallback(
    (pluginId: string, direction: PluginMoveDirection): boolean => {
      if (saving) {
        return false;
      }
      const index = orderedIds.indexOf(pluginId);
      const target = index + direction;
      return index >= 0 && target >= 0 && target < orderedIds.length;
    },
    [orderedIds, saving],
  );

  /** 保存当前钩子排序 */
  const save = useCallback(async () => {
    if (saving) {
      return;
    }
    await submit(orderedIds);
  }, [orderedIds, saving, submit]);

  /** 重置当前钩子排序，回退全局顺序 */
  const reset = useCallback(async () => {
    if (saving) {
      return;
    }
    await submit([]);
  }, [saving, submit]);

  /** 清理保存反馈 */
  const clearFeedback = useCallback(() => {
    setError(null);
    setSaved(false);
  }, []);

  return {
    hook,
    hookOptions,
    plugins: orderedPlugins,
    rankedIds: resolution.rankedIds,
    saving,
    error,
    saved,
    dirty,
    selectHook,
    move,
    canMove,
    save,
    reset,
    clearFeedback,
  };
};
