import { t } from '../../../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../../../providers/windowWrapperConfig';
import { DownloaderButton } from '../../../../../components/ui/Button';
import { DownloaderTheme } from '../../../../../styles/tokens';
import {
  buildTaskTrackerApplyList,
  buildTaskTrackerRows,
} from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type { TaskTrackerPlan } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';
import type { TrackerHealth } from '../../../../../../../../../main/utils/aria2/tracker/types';
import { TrackerPreviewList } from './TrackerPreviewList';
import type { TrackerPreviewListRow } from './TrackerPreviewList';

/** 预览区块 */
const PreviewSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
`;

/** 预览标题 */
const PreviewTitle = styled.div`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 工具栏 */
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

/** 摘要 */
const PreviewSummary = styled.div`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 提示文本 */
const Hint = styled.div`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 空列表警告 */
const DraftWarning = styled.div`
  padding: 6px 8px;
  border: 1px solid var(--dl-destructive);
  border-radius: 6px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-destructive);
`;

/** Tracker 预览对话框属性 */
export interface TrackerPreviewModalProps {
  /** 是否打开 */
  open: boolean;
  /** 任务级计划 */
  plan: TaskTrackerPlan | null;
  /** Tracker 健康记录 */
  healthMap: Record<string, TrackerHealth>;
  /** 是否应用中 */
  applying: boolean;
  /** 计划是否存在待同步变更 */
  canApply: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 应用编辑后的 Tracker 列表 */
  onApply: (trackers: string[]) => void;
}

/**
 * Tracker 预览对话框
 * 展示健康状态与启用状态，支持逐行移除、重置与仅应用编辑后的列表
 * @param props 预览对话框属性
 * @returns 对话框元素
 */
export const TrackerPreviewModal: React.FC<TrackerPreviewModalProps> = ({
  open,
  plan,
  healthMap,
  applying,
  canApply,
  onClose,
  onApply,
}: TrackerPreviewModalProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const [removedUrls, setRemovedUrls] = useState<string[]>([]);

  // 打开对话框或任务计划变化时重置编辑状态
  useEffect(() => {
    if (open) {
      setRemovedUrls([]);
    }
  }, [open, plan]);

  // 合并计划行与用户移除状态
  const rows = useMemo<TrackerPreviewListRow[]>(() => {
    if (!plan) {
      return [];
    }
    return buildTaskTrackerRows(plan, healthMap).map((row) => {
      const removedByUser = removedUrls.includes(row.url);
      return {
        ...row,
        enabled: row.enabled && !removedByUser,
        removedByUser,
      };
    });
  }, [healthMap, plan, removedUrls]);

  // 按计划顺序剔除用户移除项，重复地址自动合并
  const applyList = useMemo(
    () => (plan ? buildTaskTrackerApplyList(plan, removedUrls) : []),
    [plan, removedUrls],
  );

  // 是否存在用户编辑
  const dirty = removedUrls.length > 0;
  // 是否可提交
  const submitEnabled =
    !applying && Boolean(plan) && (canApply || dirty);

  // 移除单行
  const handleRemove = useCallback((url: string) => {
    setRemovedUrls((previous) =>
      previous.includes(url) ? previous : [...previous, url],
    );
  }, []);

  // 重置为计划目标列表
  const handleReset = useCallback(() => {
    setRemovedUrls([]);
  }, []);

  // 提交编辑后的列表
  const handleApply = useCallback(() => {
    if (!submitEnabled) {
      return;
    }
    onApply(applyList);
  }, [applyList, onApply, submitEnabled]);

  return (
    <Modal
      open={open}
      title={t("Preview global tracker sync")}
      width="min(600px, calc(100% - 32px))"
      centered
      okText={t("Apply")}
      cancelText={t("Cancel")}
      confirmLoading={applying}
      okButtonProps={{ disabled: !submitEnabled }}
      cancelButtonProps={{ disabled: applying }}
      mask={{ closable: !applying }}
      closable={!applying}
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={handleApply}
      onCancel={onClose}
    >
      <PreviewSection>
        <span>
          {plan?.requiresPause
            ? t("Active tasks are paused before applying and resume automatically afterwards.")
            : t("Writes directly to the task trackers.")}
        </span>
        <Toolbar>
          <PreviewTitle>
            {t("Keep")} {applyList.length} {t("items")}
          </PreviewTitle>
          <DownloaderButton
            size="xs"
            variant="outline"
            disabled={applying || !dirty}
            onClick={handleReset}
          >
            {t("Reset")}
          </DownloaderButton>
        </Toolbar>
        <TrackerPreviewList
          rows={rows}
          applying={applying}
          onRemove={handleRemove}
        />
        {applyList.length === 0 ? (
          <DraftWarning>
            {t("All trackers will be removed from this task.")}
          </DraftWarning>
        ) : null}
        <Hint>{t("Duplicate tracker URLs are merged automatically.")}</Hint>
        <PreviewSummary>
          {t("Add")} {plan?.added.length ?? 0} · {t("Remove")}{' '}
          {plan?.removed.length ?? 0} · {t("Keep")}{' '}
          {plan?.retained.length ?? 0} · {plan?.excluded.length ?? 0}{' '}
          {t("items · excluded")}
        </PreviewSummary>
      </PreviewSection>
    </Modal>
  );
};
