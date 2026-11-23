import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';

/** 重启确认弹窗属性 */
interface RestartConfirmModalProps {
  /** 是否打开 */
  open: boolean;
  /** 是否正在重启 */
  loading: boolean;
  /** 稍后处理 */
  onCancel: () => void;
  /** 立即重启 */
  onConfirm: () => void;
}

/** 硬件加速重启确认弹窗 */
export const RestartConfirmModal = ({
  open,
  loading,
  onCancel,
  onConfirm,
}: RestartConfirmModalProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <Modal
      title="需要重启应用"
      open={open}
      onCancel={onCancel}
      onOk={onConfirm}
      okText="立即重启"
      cancelText="稍后重启"
      confirmLoading={loading}
      mask={{ closable: false }}
      getContainer={() => document.getElementById(containerId) ?? document.body}
    >
      <p>硬件加速设置已保存，需要重启应用后生效。</p>
      <p>重启期间下载任务会暂停，完成后可继续下载。</p>
    </Modal>
  );
};

export default RestartConfirmModal;
