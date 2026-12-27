import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

/** 更新重启确认弹窗属性 */
interface InstallConfirmModalProps {
  /** 是否打开 */
  open: boolean;
  /** 是否已经在安装重启 */
  loading: boolean;
  /** 取消 */
  onCancel: () => void;
  /** 确认安装 */
  onConfirm: () => void;
}

/** 安装更新前确认，挂载到当前设置窗口容器 */
export const InstallConfirmModal = ({
  open,
  loading,
  onCancel,
  onConfirm,
}: InstallConfirmModalProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <Modal
      title="安装更新并重启？"
      open={open}
      onCancel={onCancel}
      onOk={onConfirm}
      okText="立即重启"
      cancelText="稍后"
      confirmLoading={loading}
      closable={!loading}
      keyboard={!loading}
      cancelButtonProps={{ disabled: loading }}
      mask={{ closable: false }}
      getContainer={() => document.getElementById(containerId) ?? document.body}
    >
      <p>已下载的新版本将在重启 Yuna 后生效。</p>
      <p>重启会中断正在进行的下载和应用内操作，请先保存工作。</p>
    </Modal>
  );
};

export default InstallConfirmModal;
