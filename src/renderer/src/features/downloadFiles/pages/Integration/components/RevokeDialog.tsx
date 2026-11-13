import React from 'react';
import { Modal } from 'antd';
import type { TrustedClientInfo } from '../../../../../../../main/utils/downloadBridge/types';
import { DialogText, Mono } from '../styles';
import { browserLabel } from '../utils';

/** 撤销对话框属性 */
interface RevokeDialogProps {
  /** 待撤销客户端 */
  client: TrustedClientInfo | null;
  /** 是否加载中 */
  loading: boolean;
  /** 窗口容器标识 */
  containerId: string;
  /** 取消 */
  onCancel: () => void;
  /** 确认 */
  onConfirm: () => void;
}

/**
 * 撤销可信扩展确认框
 * @param props 组件属性
 * @returns 对话框
 */
export const RevokeDialog: React.FC<RevokeDialogProps> = ({
  client,
  loading,
  containerId,
  onCancel,
  onConfirm,
}: RevokeDialogProps) => {
  const container = document.getElementById(containerId);
  return (
    <Modal
      open={client !== null}
      title="撤销可信扩展"
      className="dl-confirm-modal"
      getContainer={container ?? false}
      confirmLoading={loading}
      okText="撤销"
      cancelText="取消"
      okButtonProps={{ danger: true, loading }}
      onCancel={onCancel}
      onOk={onConfirm}
      closable={!loading}
    >
      <DialogText>
        撤销后该扩展的本地令牌立即失效，需要重新生成配对码并完成确认。
      </DialogText>
      {client ? (
        <DialogText>
          扩展：<Mono>{client.extensionId}</Mono>
          <br />
          浏览器：{browserLabel(client.browser)}
        </DialogText>
      ) : null}
    </Modal>
  );
};
