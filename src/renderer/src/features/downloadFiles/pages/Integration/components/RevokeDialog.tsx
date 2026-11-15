import { t } from '../../../i18n';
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
      title={t("Revoke trusted extension")}
      className="dl-confirm-modal"
      getContainer={container ?? false}
      confirmLoading={loading}
      okText={t("Revoke")}
      cancelText={t("Cancel")}
      okButtonProps={{ danger: true, loading }}
      onCancel={onCancel}
      onOk={onConfirm}
      closable={!loading}
    >
      <DialogText>
        {t("Revoking invalidates the extension's local token immediately; generate a new pairing code and confirm again.")}
      </DialogText>
      {client ? (
        <DialogText>
          {t("Extension:")}<Mono>{client.extensionId}</Mono>
          <br />
          {t("Browser:")}{' '}{browserLabel(client.browser)}
        </DialogText>
      ) : null}
    </Modal>
  );
};
