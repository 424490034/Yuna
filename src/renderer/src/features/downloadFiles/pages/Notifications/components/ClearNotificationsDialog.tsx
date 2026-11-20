import React from 'react';
import { t } from '../../../i18n';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { ClearNotificationsDialogProps } from '../types';

/**
 * 清空通知确认框
 * @param props 确认框属性
 * @returns 确认框元素
 */
export const ClearNotificationsDialog: React.FC<
  ClearNotificationsDialogProps
> = ({
  open,
  count,
  loading,
  error,
  onConfirm,
  onCancel,
}: ClearNotificationsDialogProps) => {
  // 基础说明与失败信息
  const content = error
    ? `${t('Clear all {0} notifications? This cannot be undone.', {
        '0': count,
      })} ${error}`
    : t('Clear all {0} notifications? This cannot be undone.', {
        '0': count,
      });
  return (
    <ConfirmDialog
      open={open}
      title={t('Clear notifications')}
      content={content}
      danger
      loading={loading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
};
