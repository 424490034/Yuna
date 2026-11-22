import { t } from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { DownloaderCheckbox } from '../../../components/ui/Form';
import { formatBytes } from '../utils';
import type { DownloadTaskView } from '../types';
import {
  DialogBody,
  EstimateLabel,
  EstimateRow,
  EstimateValue,
  Hint,
  OptionRow,
  OptionText,
  TaskSummary,
} from './RemoveTasksDialog.styles';

/** 移除任务对话框属性 */
export interface RemoveTasksDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 待移除任务 */
  tasks: DownloadTaskView[];
  /** 默认是否同时删除本地文件 */
  defaultDeleteFiles?: boolean;
  /** 是否处理中 */
  loading?: boolean;
  /** 确认回调 */
  onConfirm: (deleteFiles: boolean) => void;
  /** 取消回调 */
  onCancel: () => void;
}

/**
 * 移除任务对话框
 * 通过同一对话框承载移除任务与删除文件的组合操作
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const RemoveTasksDialog: React.FC<RemoveTasksDialogProps> = ({
  open,
  tasks,
  defaultDeleteFiles = false,
  loading = false,
  onConfirm,
  onCancel,
}: RemoveTasksDialogProps) => {
  // 当前窗口容器
  const { containerId } = useWindowWrapperConfigContext();
  // 是否同时删除本地文件
  const [deleteFiles, setDeleteFiles] = useState(defaultDeleteFiles);

  // 每次打开时按入口默认值重置勾选
  useEffect(() => {
    if (open) {
      setDeleteFiles(defaultDeleteFiles);
    }
  }, [defaultDeleteFiles, open]);

  // 预计释放空间
  const estimatedBytes = useMemo(
    () =>
      tasks.reduce(
        (sum, task) => sum + Math.max(0, task.completedBytes),
        0,
      ),
    [tasks],
  );

  // 是否为批量操作
  const isBatch = tasks.length > 1;
  // 对话框标题
  const title = isBatch
    ? t("Remove selected tasks")
    : t("Remove task");
  // 确认按钮文案
  const okText = deleteFiles
    ? t("Remove and delete files")
    : t("Remove task");

  // 切换删除文件选项
  const handleToggleDeleteFiles = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setDeleteFiles(event.target.checked);
    },
    [],
  );

  // 确认移除
  const handleConfirm = useCallback(() => {
    onConfirm(deleteFiles);
  }, [deleteFiles, onConfirm]);

  return (
    <Modal
      open={open}
      title={title}
      width="min(520px, calc(100% - 32px))"
      okText={okText}
      cancelText={t("Cancel")}
      okButtonProps={{ danger: deleteFiles }}
      cancelButtonProps={{ disabled: loading }}
      confirmLoading={loading}
      mask={{ closable: !loading }}
      closable={!loading}
      centered
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={handleConfirm}
      onCancel={onCancel}
    >
      <DialogBody>
        <TaskSummary>
          {isBatch
            ? t("Remove {0} tasks", { "0": tasks.length })
            : tasks[0]?.name ?? t("Remove task")}
        </TaskSummary>
        <OptionRow>
          <DownloaderCheckbox
            checked={deleteFiles}
            disabled={loading}
            ariaLabel={t("Also delete local files")}
            onChange={handleToggleDeleteFiles}
          />
          <OptionText>{t("Also delete local files")}</OptionText>
        </OptionRow>
        <EstimateRow>
          <EstimateLabel>{t("Estimated space to free")}</EstimateLabel>
          <EstimateValue>{formatBytes(estimatedBytes)}</EstimateValue>
        </EstimateRow>
        <Hint $danger={deleteFiles}>
          {deleteFiles
            ? t("Files will be moved to trash or deleted permanently according to settings.")
            : t("Only task records will be removed; local files are kept.")}
        </Hint>
      </DialogBody>
    </Modal>
  );
};
