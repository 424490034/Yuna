import { t } from '../../../../../i18n';
import { useCallback, useEffect, useState } from 'react';
import { useChangeTaskTrackers } from '../../../../../../../apis/aria2/query';
import {
  usePauseTask,
  useResumeTask,
} from '../../../../../../../apis/aria2/task';
import { useMessage } from '../../../../../../../hooks/useMessage';
import type { DownloadTaskView } from '../../../types';
import { normalizeTaskTrackerList } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type { TaskTrackerPlan } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import {
  normalizeTaskTrackerError,
  resolveTaskTrackerApplyDecision,
  resolveTaskTrackerFailureDecision,
} from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerApply';
import { parseTrackerDraft } from '../utils/tracker';

/** Tracker 应用参数 */
export interface UseTaskTrackerApplyParams {
  /** 任务视图 */
  task: DownloadTaskView;
  /** 任务级计划 */
  plan: TaskTrackerPlan | null;
  /** 是否可编辑 */
  editable: boolean;
  /** 刷新任务详情 */
  onRefresh: () => Promise<void>;
  /** 刷新计划 */
  refreshPlan: () => void;
}

/** Tracker 应用结果 */
export interface UseTaskTrackerApplyResult {
  /** 编辑模式 */
  mode: 'read' | 'edit';
  /** 编辑草稿 */
  draft: string;
  /** 设置编辑草稿 */
  setDraft: (value: string) => void;
  /** 预览对话框是否打开 */
  previewOpen: boolean;
  /** 设置预览对话框 */
  setPreviewOpen: (open: boolean) => void;
  /** 当前忙碌动作 */
  busy: 'apply' | 'save' | null;
  /** 进入编辑 */
  startEdit: () => void;
  /** 取消编辑 */
  cancelEdit: () => void;
  /** 保存编辑 */
  handleSave: () => Promise<void>;
  /** 应用编辑后的 Tracker 列表 */
  handleApply: (trackers: string[]) => Promise<void>;
}

/** 判断两个 Tracker 集合是否一致 */
const sameTrackerSet = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((url) => right.includes(url));

/**
 * 管理 Tracker 编辑与同步应用
 * 活动任务写入前暂停，成功后恢复；写入失败时恢复原状态
 * @param params 应用参数
 * @returns 编辑与应用状态
 */
export const useTaskTrackerApply = ({
  task,
  plan,
  editable,
  onRefresh,
  refreshPlan,
}: UseTaskTrackerApplyParams): UseTaskTrackerApplyResult => {
  const message = useMessage();
  const [, changeTrackers] = useChangeTaskTrackers();
  const [, pauseTask] = usePauseTask({ gid: task.id });
  const [, resumeTask] = useResumeTask({ gid: task.id });
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [draft, setDraft] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState<'apply' | 'save' | null>(null);

  // 任务切换时重置编辑状态
  useEffect(() => {
    setMode('read');
    setPreviewOpen(false);
    setDraft('');
  }, [task.id]);

  // 不可编辑时退出编辑态
  useEffect(() => {
    if (!editable) {
      setMode('read');
    }
  }, [editable]);

  // 写入 Tracker 并按需暂停恢复
  const applyTrackers = useCallback(
    async (nextTrackers: string[], changed: boolean): Promise<boolean> => {
      if (!changed) {
        return true;
      }
      const decision = resolveTaskTrackerApplyDecision(
        task.status,
        changed,
      );
      let pausedByApply = false;
      let writeSucceeded = false;
      let resumed = false;
      try {
        if (decision.pause) {
          await pauseTask({ data: { gid: task.id } });
          pausedByApply = true;
        }
        await changeTrackers({
          data: {
            gid: task.id,
            trackers: nextTrackers,
            mode: 'write',
          },
        });
        writeSucceeded = true;
        if (decision.resume) {
          await resumeTask({ data: { gid: task.id } });
          resumed = true;
        }
        message.success(t("Tracker saved"));
        setPreviewOpen(false);
        await onRefresh();
        refreshPlan();
        return true;
      } catch (error) {
        const failure = resolveTaskTrackerFailureDecision(pausedByApply);
        let restored = resumed;
        if (failure.resume && !restored) {
          try {
            await resumeTask({ data: { gid: task.id } });
            restored = true;
          } catch {
            restored = false;
          }
        }
        if (writeSucceeded) {
          message.warning(
            restored
              ? t("Tracker saved; the task resumed")
              : t("Tracker written, but the task could not be resumed; please resume it manually"),
          );
        } else {
          message.error(
            failure.resume && !restored
              ? t("Tracker write failed and the task could not be resumed; please resume it manually")
              : restored
                ? t("Tracker write failed; the task was restored to its previous state")
                : normalizeTaskTrackerError(error),
          );
        }
        return false;
      }
    },
    [
      changeTrackers,
      message,
      onRefresh,
      pauseTask,
      refreshPlan,
      resumeTask,
      task.id,
      task.status,
    ],
  );

  // 进入编辑
  const startEdit = useCallback(() => {
    if (!plan || !editable) {
      return;
    }
    const editableTrackers = plan.effective.filter(
      (url) => !plan.original.includes(url),
    );
    setDraft(editableTrackers.join('\n'));
    setMode('edit');
  }, [editable, plan]);

  // 取消编辑
  const cancelEdit = useCallback(() => {
    setMode('read');
  }, []);

  // 保存编辑
  const handleSave = useCallback(async () => {
    if (!plan) {
      return;
    }
    const { valid, dropped } = parseTrackerDraft(draft);
    if (dropped > 0) {
      message.warning(t("Ignored {0} invalid tracker lines", { "0": dropped }));
    }
    const next = normalizeTaskTrackerList([...plan.original, ...valid]);
    if (sameTrackerSet(next, plan.effective)) {
      setMode('read');
      return;
    }
    setBusy('save');
    try {
      const success = await applyTrackers(next, true);
      if (success) {
        setMode('read');
      }
    } finally {
      setBusy(null);
    }
  }, [applyTrackers, draft, message, plan]);

  // 应用编辑后的 Tracker 列表
  const handleApply = useCallback(
    async (trackers: string[]) => {
      if (!plan || busy) {
        return;
      }
      const next = normalizeTaskTrackerList(trackers);
      // 编辑结果与当前任务一致时无需写入
      if (sameTrackerSet(next, plan.effective)) {
        setPreviewOpen(false);
        return;
      }
      setBusy('apply');
      try {
        await applyTrackers(next, true);
      } finally {
        setBusy(null);
      }
    },
    [applyTrackers, busy, plan],
  );

  return {
    mode,
    draft,
    setDraft,
    previewOpen,
    setPreviewOpen,
    busy,
    startEdit,
    cancelEdit,
    handleSave,
    handleApply,
  };
};
