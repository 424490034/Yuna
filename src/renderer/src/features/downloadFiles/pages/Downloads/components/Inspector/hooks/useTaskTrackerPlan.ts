import type { TaskStatus } from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';
import {
  useTaskTrackerApply,
} from './useTaskTrackerApply';
import type { UseTaskTrackerApplyResult } from './useTaskTrackerApply';
import { useTaskTrackerPreview } from './useTaskTrackerPreview';
import type { UseTaskTrackerPreviewResult } from './useTaskTrackerPreview';

/** 任务 Tracker 计划参数 */
export interface UseTaskTrackerPlanParams {
  /** 任务视图 */
  task: DownloadTaskView;
  /** 任务状态 */
  status?: TaskStatus;
  /** 刷新任务详情 */
  onRefresh: () => Promise<void>;
}

/** 任务 Tracker 计划结果 */
export type UseTaskTrackerPlanResult = UseTaskTrackerPreviewResult &
  UseTaskTrackerApplyResult;

/**
 * 组合任务 Tracker 预览与编辑应用
 * @param params 计划参数
 * @returns 计划状态与操作
 */
export const useTaskTrackerPlan = ({
  task,
  status,
  onRefresh,
}: UseTaskTrackerPlanParams): UseTaskTrackerPlanResult => {
  const preview = useTaskTrackerPreview({ task, status });
  const apply = useTaskTrackerApply({
    task,
    plan: preview.plan,
    editable: preview.editable,
    onRefresh,
    refreshPlan: preview.refreshPlan,
  });

  return { ...preview, ...apply };
};
