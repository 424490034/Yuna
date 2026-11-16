import { t } from '../../../i18n';
import React from 'react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { ModalBody } from '../packageStyles';
import { Notice } from '../sectionStyles';

/** 市场卸载确认弹窗属性 */
export interface MarketplaceUninstallDialogProps {
  /** 插件名称 */
  name: string;
  /** 是否提交中 */
  busy: boolean;
  /** 确认卸载 */
  onConfirm: () => void;
  /** 取消卸载 */
  onCancel: () => void;
}

/**
 * 远程市场插件卸载确认弹窗
 * @param props 弹窗属性
 * @returns 确认弹窗
 */
export const MarketplaceUninstallDialog: React.FC<
  MarketplaceUninstallDialogProps
> = ({ name, busy, onConfirm, onCancel }: MarketplaceUninstallDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  return (
    <Modal
      open
      title={t('Uninstall remote plugin')}
      okText={t('Uninstall')}
      cancelText={t('Cancel')}
      confirmLoading={busy}
      okButtonProps={{ danger: true, loading: busy }}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      mask={{ closable: !busy }}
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
      <ModalBody>
        <Notice>
          {t('Uninstall {0}?', { '0': name })}
          <br />
          {t(
            'Uninstalling removes the package files and install record. Plugin configuration and logs stay in the local store.',
          )}
        </Notice>
      </ModalBody>
    </Modal>
  );
};
