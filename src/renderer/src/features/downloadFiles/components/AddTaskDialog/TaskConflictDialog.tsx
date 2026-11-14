import { t } from '../../i18n';
import React, { useEffect, useState } from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';
import { DownloaderButton } from '../ui/Button';
import {
  ConflictActions,
  ConflictBody,
  ConflictMeta,
  ConflictPosition,
  ConflictReason,
} from './styles';
import type {
  ConflictAction,
  DuplicateConflict,
  DuplicateConflictReason,
} from './duplicates';

/** 冲突原因文案键 */
const REASON_MESSAGES: Record<DuplicateConflictReason, string> = {
  'duplicate-uri': 'A task for the same link is already in the download queue.',
  'active-info-hash':
    'A task for the same torrent is already in the download queue.',
  'selection-mismatch':
    'The same torrent exists in the target directory with a different file selection.',
  'existing-files': 'A file with the same name already exists in the target directory.',
};

/** 冲突对话框属性 */
export interface TaskConflictDialogProps {
  /** 当前冲突 */
  conflict: DuplicateConflict | null;
  /** 当前冲突序号 */
  position: { index: number; total: number } | null;
  /** 是否正在处理 */
  busy: boolean;
  /** 查看已有任务 */
  onViewExisting: () => void;
  /** 创建副本 */
  onCreateCopy: () => void;
  /** 使用已有文件 */
  onUseExisting: () => void;
  /** 稍后处理 */
  onDismiss: () => void;
}

/**
 * 重复任务冲突对话框
 * 逐项展示冲突并按可用动作处理
 * @param props 冲突对话框属性
 * @returns 冲突对话框元素
 */
export const TaskConflictDialog: React.FC<TaskConflictDialogProps> = ({
  conflict,
  position,
  busy,
  onViewExisting,
  onCreateCopy,
  onUseExisting,
  onDismiss,
}: TaskConflictDialogProps) => {
  // 当前窗口容器
  const { containerId } = useWindowWrapperConfigContext();
  // 正在执行的动作
  const [pending, setPending] = useState<ConflictAction | null>(null);

  useEffect(() => {
    setPending(null);
  }, [conflict]);

  /** 执行动作并标记加载 */
  const run = (action: ConflictAction, handler: () => void) => {
    setPending(action);
    handler();
  };

  return (
    <Modal
      open={conflict !== null}
      title={t("Task already exists")}
      footer={null}
      width="min(520px, calc(100% - 32px))"
      centered
      destroyOnHidden
      mask={{ closable: !busy }}
      closable={!busy}
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onCancel={() => {
        if (!busy) {
          onDismiss();
        }
      }}
    >
      {conflict ? (
        <ConflictBody>
          {position ? (
            <ConflictPosition>
              {t("Conflict {0} of {1}", {
                "0": position.index,
                "1": position.total,
              })}
            </ConflictPosition>
          ) : null}
          <ConflictReason>{t(REASON_MESSAGES[conflict.reason])}</ConflictReason>
          <ConflictMeta title={conflict.url ?? conflict.name}>
            {conflict.url ?? conflict.name}
          </ConflictMeta>
          <ConflictMeta title={conflict.existingTaskName ?? conflict.name}>
            {t("Existing task: {0}", {
              "0": conflict.existingTaskName ?? conflict.name,
            })}
            {conflict.existingTaskStatus
              ? ` (${conflict.existingTaskStatus})`
              : ''}
          </ConflictMeta>
          <ConflictActions>
            <DownloaderButton
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onDismiss()}
            >
              {t("Resolve later")}
            </DownloaderButton>
            {conflict.canViewExisting ? (
              <DownloaderButton
                size="sm"
                variant="outline"
                loading={busy && pending === 'view-existing'}
                disabled={busy}
                onClick={() => run('view-existing', onViewExisting)}
              >
                {t("Show existing task")}
              </DownloaderButton>
            ) : null}
            {conflict.canUseExisting ? (
              <DownloaderButton
                size="sm"
                variant="outline"
                loading={busy && pending === 'use-existing'}
                disabled={busy}
                onClick={() => run('use-existing', onUseExisting)}
              >
                {t("Use existing files")}
              </DownloaderButton>
            ) : null}
            {conflict.canCreateCopy ? (
              <DownloaderButton
                size="sm"
                variant="primary"
                loading={busy && pending === 'create-copy'}
                disabled={busy}
                onClick={() => run('create-copy', onCreateCopy)}
              >
                {t("Create copy")}
              </DownloaderButton>
            ) : null}
          </ConflictActions>
        </ConflictBody>
      ) : null}
    </Modal>
  );
};
