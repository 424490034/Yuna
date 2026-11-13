import { t } from '../../../i18n';
import { useCallback, useEffect, useState } from 'react';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useGetTrackerList,
  useProbeTrackers,
  useRefreshTrackers,
  useRetryTrackerSources,
  useSaveTrackerBlacklist,
  useSaveTrackerSettings,
  useSyncTrackers,
} from '../../../../../apis/aria2/tracker';
import type {
  TrackerListResponse,
  TrackerSettings,
  TrackerSource,
} from '../../../../../../../main/utils/aria2/tracker/types';
import type { TrackerProbeResult } from '../../../../../../../main/utils/aria2/utils/trackerProbe';

/** 忙碌动作 */
export type TrackerBusyAction =
  | 'sync'
  | 'refresh'
  | 'retry'
  | 'probe'
  | 'sources'
  | 'blacklist';

/** Tracker 数据 Hook 返回值 */
export interface UseTrackerDataResult {
  /** 列表数据 */
  list: TrackerListResponse | undefined;
  /** 是否首次加载 */
  loading: boolean;
  /** 错误信息 */
  error: string;
  /** 当前忙碌动作 */
  busy: TrackerBusyAction | null;
  /** 同步 */
  sync: () => Promise<void>;
  /** 刷新探测 */
  refresh: () => Promise<void>;
  /** 重试失败来源 */
  retry: () => Promise<void>;
  /** 探测指定 Tracker */
  probe: (trackers: string[]) => Promise<TrackerProbeResult[]>;
  /** 保存来源 */
  saveSources: (
    kind: 'tracker' | 'blacklist',
    sources: TrackerSource[],
  ) => Promise<void>;
  /** 保存配置 */
  saveSettings: (
    patch: Partial<TrackerSettings>,
    sync?: boolean,
  ) => Promise<void>;
  /** 保存手动黑名单 */
  saveBlacklist: (trackers: string[]) => Promise<void>;
}

/**
 * Tracker 页面数据与动作
 * @returns 数据与动作
 */
export const useTrackerData = (): UseTrackerDataResult => {
  const message = useMessage();
  const [listResult, refetch] = useGetTrackerList();
  const [, syncRequest] = useSyncTrackers();
  const [, refreshRequest] = useRefreshTrackers();
  const [, retryRequest] = useRetryTrackerSources();
  const [, saveSettingsRequest] = useSaveTrackerSettings();
  const [, saveBlacklistRequest] = useSaveTrackerBlacklist();
  const [, probeRequest] = useProbeTrackers();
  const [busy, setBusy] = useState<TrackerBusyAction | null>(null);
  const [error, setError] = useState('');

  // 订阅 Tracker 事件并实时刷新
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as { type?: string } | undefined;
        if (payload?.type === 'tracker-sync') {
          void refetch();
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, [refetch]);

  // 执行动作并统一处理忙碌态与错误
  const run = useCallback(
    async <T,>(
      action: TrackerBusyAction,
      operation: () => Promise<T>,
      successText?: string,
    ): Promise<T | undefined> => {
      setBusy(action);
      setError('');
      try {
        const result = await operation();
        if (successText) {
          message.success(successText);
        }
        return result;
      } catch (err) {
        const text = (err as Error).message || t("Operation failed");
        setError(text);
        message.error(text);
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [message],
  );

  // 同步 Tracker
  const sync = useCallback(async () => {
    await run(
      'sync',
      async () => {
        await syncRequest({ data: null });
        await refetch();
      },
      t("Tracker sync completed"),
    );
  }, [refetch, run, syncRequest]);

  // 刷新健康探测
  const refresh = useCallback(async () => {
    await run(
      'refresh',
      async () => {
        await refreshRequest({ data: null });
        await refetch();
      },
      t("Tracker health refreshed"),
    );
  }, [refetch, refreshRequest, run]);

  // 重试失败来源
  const retry = useCallback(async () => {
    await run(
      'retry',
      async () => {
        await retryRequest({ data: null });
        await refetch();
      },
      t("Retried failed sources"),
    );
  }, [refetch, retryRequest, run]);

  // 探测指定 Tracker
  const probe = useCallback(
    async (trackers: string[]) =>
      (await run(
        'probe',
        () => probeRequest({ data: { trackers } }),
        t("Tracker probe completed"),
      ))?.data?.results ?? [],
    [probeRequest, run],
  );

  // 保存来源启用状态
  const saveSources = useCallback(
    async (kind: 'tracker' | 'blacklist', sources: TrackerSource[]) => {
      await run('sources', async () => {
        await saveSettingsRequest({
          data: {
            settings:
              kind === 'tracker'
                ? { sources }
                : { blacklistSources: sources },
          },
        });
        await refetch();
      });
    },
    [refetch, run, saveSettingsRequest],
  );

  // 保存配置
  const saveSettings = useCallback(
    async (patch: Partial<TrackerSettings>, syncNow = false) => {
      await run(
        'sources',
        async () => {
          await saveSettingsRequest({ data: { settings: patch, sync: syncNow } });
          await refetch();
        },
        t("Tracker configuration saved"),
      );
    },
    [refetch, run, saveSettingsRequest],
  );

  // 保存手动黑名单
  const saveBlacklist = useCallback(
    async (trackers: string[]) => {
      await run(
        'blacklist',
        async () => {
          await saveBlacklistRequest({ data: { trackers } });
          await refetch();
        },
        t("Tracker blocklist saved"),
      );
    },
    [refetch, run, saveBlacklistRequest],
  );

  return {
    list: listResult.data,
    loading: listResult.loading,
    error: error || (listResult.error ? t("Failed to load tracker data") : ''),
    busy,
    sync,
    refresh,
    retry,
    probe,
    saveSources,
    saveSettings,
    saveBlacklist,
  };
};
