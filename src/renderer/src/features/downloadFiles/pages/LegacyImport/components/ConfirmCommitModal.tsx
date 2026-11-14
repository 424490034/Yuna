import { t } from '../../../i18n';
import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

/** 提交确认属性 */
export interface ConfirmCommitModalProps {
  /** 是否打开 */
  open: boolean;
  /** 选中数量 */
  count: number;
  /** 是否提交中 */
  loading: boolean;
  /** 确认回调 */
  onConfirm: () => void;
  /** 取消回调 */
  onCancel: () => void;
}

/**
 * 迁移提交确认对话框
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const ConfirmCommitModal: React.FC<ConfirmCommitModalProps> = ({
  open,
  count,
  loading,
  onConfirm,
  onCancel,
}: ConfirmCommitModalProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const container = containerId
    ? document.getElementById(containerId)
    : null;
  return (
    <Modal
      open={open}
      title={t("Confirm legacy task migration")}
      width="min(460px, calc(100% - 32px))"
      okText={t("Start migration")}
      cancelText={t("Cancel")}
      centered
      destroyOnHidden
      className="dl-confirm-modal"
      confirmLoading={loading}
      maskClosable={!loading}
      closable={!loading}
      cancelButtonProps={{ disabled: loading }}
      getContainer={() => container ?? document.body}
      onOk={onConfirm}
      onCancel={onCancel}
    >
      {t("Will import")} {count} {t("tasks and create a backup. Imported tasks stay paused, do not start automatically and do not overwrite existing files.")}
    </Modal>
  );
};
