import { t } from '../../../../../i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TaskStatus } from '../../../../../../../apis/aria2/query';
import { useChangeTaskTrackers } from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';
import {
  buildTaskTrackerRows,
  flattenAnnounceList,
} from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type {
  TaskTrackerPlan,
  TaskTrackerRow,
} from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import { normalizeTaskTrackerError } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerApply';
import type { TrackerHealth } from '../../../../../../../../../main/utils/aria2/tracker/types';
import { getTrackerReadOnlyReason } from '../utils/tracker';

/** Tracker 预览参数 */
export interface UseTaskTrackerPreviewParams {
  /** 任务视图 */
  task: DownloadTaskView;
  /** 任务状态 */
  status?: TaskStatus;
}

/** Tracker 预览结果 */
export interface UseTaskTrackerPreviewResult {
  /** 任务级计划 */
  plan: TaskTrackerPlan | null;
  /** 计划错误 */
  planError: string;
  /** 是否读取计划中 */
  loadingPlan: boolean;
  /** 展示行 */
  rows: TaskTrackerRow[];
  /** Tracker 健康记录 */
  healthMap: Record<string, TrackerHealth>;
  /** 是否可编辑 */
  editable: boolean;
  /** 只读原因 */
  readOnlyReason: string;
  /** 是否存在变更 */
  hasChanges: boolean;
  /** 是否私有种子 */
  isPrivate: boolean;
  /** 同步按钮禁用原因 */
  syncDisabledReason?: string;
  /** 刷新计划 */
  refreshPlan: () => void;
}

/**
 * 读取任务级 Tracker 计划
 * @param params 预览参数
 * @returns 计划状态
 */
export const useTaskTrackerPreview = ({
  task,
  status,
}: UseTaskTrackerPreviewParams): UseTaskTrackerPreviewResult => {
  const [, changeTrackers] = useChangeTaskTrackers();
  const [plan, setPlan] = useState<TaskTrackerPlan | null>(null);
  const [healthMap, setHealthMap] = useState<Record<string, TrackerHealth>>({});
  const [planError, setPlanError] = useState('');
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  // 是否为 BT 任务
  const isBt = Boolean(status?.bittorrent) || task.isBitTorrent;
  // 只读原因
  const readOnlyReason = getTrackerReadOnlyReason(task, isBt);
  // 是否可编辑
  const editable = !readOnlyReason;

  // 读取任务级 Tracker 计划
  useEffect(() => {
    let disposed = false;
    if (!editable) {
      setPlan(null);
      setHealthMap({});
      setPlanError('');
      setLoadingPlan(false);
      return () => {
        disposed = true;
      };
    }
    setLoadingPlan(true);
    setPlanError('');
    void changeTrackers({
      data: { gid: task.id, trackers: [], mode: 'preview' },
    })
      .then((response) => {
        if (disposed) {
          return;
        }
        const next = response.data?.plan;
        if (!next) {
          setPlanError(t("Failed to get tracker plan"));
          return;
        }
        setPlan(next);
        setHealthMap(response.data?.healthMap ?? {});
      })
      .catch((error: unknown) => {
        if (!disposed) {
          setPlanError(normalizeTaskTrackerError(error));
        }
      })
      .finally(() => {
        if (!disposed) {
          setLoadingPlan(false);
        }
      });
    return () => {
      disposed = true;
    };
  }, [changeTrackers, editable, refreshToken, task.id]);

  // 展示行，计划不可用时回退到种子原始 announceList
  const rows = useMemo<TaskTrackerRow[]>(() => {
    if (plan) {
      return buildTaskTrackerRows(plan, healthMap);
    }
    return flattenAnnounceList(status?.bittorrent?.announceList).map(
      (url) => ({
        url,
        role: 'original' as const,
        health: healthMap[url]?.status ?? 'unknown',
        enabled: true,
      }),
    );
  }, [healthMap, plan, status?.bittorrent?.announceList]);

  // 刷新计划
  const refreshPlan = useCallback(() => {
    setRefreshToken((value) => value + 1);
  }, []);

  // 同步按钮禁用原因
  const syncDisabledReason = useMemo(() => {
    if (readOnlyReason) {
      return readOnlyReason;
    }
    if (plan?.isPrivate) {
      return t("Private torrents do not merge global trackers");
    }
    return undefined;
  }, [plan?.isPrivate, readOnlyReason]);

  return {
    plan,
    planError,
    loadingPlan,
    rows,
    healthMap,
    editable,
    readOnlyReason,
    hasChanges: (plan?.driftCount ?? 0) > 0,
    isPrivate: plan?.isPrivate ?? false,
    syncDisabledReason,
    refreshPlan,
  };
};
