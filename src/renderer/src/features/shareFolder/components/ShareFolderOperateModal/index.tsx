import React from 'react';
import { useShareFolderStoreContext } from '../../providers/useShareFolderStore';
import { Modal } from '../../../../components/Modal';
import { ShareFolderOperateForm } from './ShareFolderOperateForm';

export const ShareFolderOperateModal = () => {
  const { operateOpen, onUpdateOperateOpen } = useShareFolderStoreContext();
  const onClose = () => {
    onUpdateOperateOpen(false);
  };

  return (
    <Modal
      open={operateOpen}
      onCancel={onClose}
      zIndex={operateOpen ? 1005 : undefined}
      footer={false}
      title="共享任务"
      destroyOnHidden
    >
      <ShareFolderOperateForm onClose={onClose} />
    </Modal>
  );
};
