import { t } from '../../i18n';
import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';
import { DialogText } from './styles';

/** 放弃草稿确认属性 */
export interface DiscardDraftDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 确认放弃 */
  onDiscard: () => void;
  /** 继续编辑 */
  onKeepEditing: () => void;
}

/**
 * 未提交草稿关闭确认
 * @param props 确认属性
 * @returns 确认对话框元素
 */
export const DiscardDraftDialog: React.FC<DiscardDraftDialogProps> = ({
  open,
  onDiscard,
  onKeepEditing,
}: DiscardDraftDialogProps) => {
  // 当前窗口容器
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <Modal
      open={open}
      title={t("Discard unsent changes?")}
      okText={t("Discard and close")}
      cancelText={t("Keep editing")}
      okButtonProps={{ danger: true }}
      centered
      destroyOnHidden
      mask={{ closable: false }}
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={onDiscard}
      onCancel={onKeepEditing}
    >
      <DialogText>{t("Your draft will be lost if you close now.")}</DialogText>
    </Modal>
  );
};
