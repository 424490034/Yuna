import { t } from '../../../i18n';
import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

/** 确认对话框属性 */
export interface ConfirmDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 标题 */
  title: string;
  /** 说明内容 */
  content: React.ReactNode;
  /** 确认按钮是否危险操作 */
  danger?: boolean;
  /** 是否处理中 */
  loading?: boolean;
  /** 确认回调 */
  onConfirm: () => void;
  /** 取消回调 */
  onCancel: () => void;
}

/**
 * 下载中心确认对话框
 * 使用受控 Modal 挂载在当前窗口内，确保关闭与 loading 状态可靠
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  content,
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => {
  // 当前窗口容器
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <Modal
      open={open}
      title={title}
      width="min(520px, calc(100% - 32px))"
      okText={t("OK")}
      cancelText={t("Cancel")}
      okButtonProps={{ danger }}
      cancelButtonProps={{ disabled: loading }}
      confirmLoading={loading}
      maskClosable={!loading}
      closable={!loading}
      centered
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={onConfirm}
      onCancel={onCancel}
    >
      {content}
    </Modal>
  );
};
