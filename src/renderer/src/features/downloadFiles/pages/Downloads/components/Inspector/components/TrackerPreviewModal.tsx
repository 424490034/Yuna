import { t } from '../../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../../../providers/windowWrapperConfig';
import { DownloaderTheme } from '../../../../../styles/tokens';
import type { TaskTrackerPlan } from '../../../../../../../../../main/utils/aria2/tracker/taskTrackerPlan';

/** 预览区块 */
const PreviewSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
`;

/** 预览标题 */
const PreviewTitle = styled.div`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 预览列表 */
const PreviewList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 预览项 */
const PreviewItem = styled.li`
  overflow-wrap: anywhere;
`;

/** Tracker 预览对话框属性 */
export interface TrackerPreviewModalProps {
  /** 是否打开 */
  open: boolean;
  /** 任务级计划 */
  plan: TaskTrackerPlan | null;
  /** 是否应用中 */
  applying: boolean;
  /** 是否可应用 */
  canApply: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 应用 */
  onApply: () => void;
}

/**
 * Tracker 同步预览对话框
 * @param props 预览对话框属性
 * @returns 对话框元素
 */
export const TrackerPreviewModal: React.FC<TrackerPreviewModalProps> = ({
  open,
  plan,
  applying,
  canApply,
  onClose,
  onApply,
}: TrackerPreviewModalProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <Modal
      open={open}
      title={t("Preview global tracker sync")}
      width="min(560px, calc(100% - 32px))"
      centered
      okText={t("Apply")}
      cancelText={t("Cancel")}
      confirmLoading={applying}
      okButtonProps={{ disabled: !canApply || applying }}
      cancelButtonProps={{ disabled: applying }}
      mask={{ closable: !applying }}
      closable={!applying}
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={onApply}
      onCancel={onClose}
    >
      <PreviewSection>
        <span>
          {plan?.requiresPause
            ? t("Active tasks are paused before applying and resume automatically afterwards.")
            : t("Writes directly to the task trackers.")}
        </span>
        <PreviewTitle>{t("Add")} {plan?.added.length ?? 0} {t("items")}</PreviewTitle>
        <PreviewList>
          {(plan?.added ?? []).map((url) => (
            <PreviewItem key={url}>{url}</PreviewItem>
          ))}
          {(plan?.added.length ?? 0) === 0 ? <PreviewItem>{t("None")}</PreviewItem> : null}
        </PreviewList>
        <PreviewTitle>{t("Remove")} {plan?.removed.length ?? 0} {t("items")}</PreviewTitle>
        <PreviewList>
          {(plan?.removed ?? []).map((url) => (
            <PreviewItem key={url}>{url}</PreviewItem>
          ))}
          {(plan?.removed.length ?? 0) === 0 ? (
            <PreviewItem>{t("None")}</PreviewItem>
          ) : null}
        </PreviewList>
        <span>
          {t("Keep")} {plan?.retained.length ?? 0} {t("items · excluded")}{' '}
          {plan?.excluded.length ?? 0} {t("items")}
        </span>
      </PreviewSection>
    </Modal>
  );
};
