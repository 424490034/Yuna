import React, { useCallback, useMemo } from 'react';
import { Modal } from '../../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';
import { useKnowledgeBaseStoreContext } from '../../providers/useKnowledgeBaseStore';
import { KnowledgeOperateForm } from './KnowledgeOperateForm';

export const KnowledgeOperateModal = () => {
  const { editingItem, modalOpen, onUpdateModalOpen, onSetDefaultGroupId } =
    useKnowledgeBaseStoreContext();

  const handleClose = useCallback(() => {
    onSetDefaultGroupId(undefined);
    onUpdateModalOpen(false);
  }, [onUpdateModalOpen, onSetDefaultGroupId]);

  const modalTitle = useMemo(() => {
    if (editingItem) {
      return '编辑知识库';
    }
    return '新增知识库';
  }, [editingItem]);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      open={modalOpen}
      onCancel={handleClose}
      zIndex={modalOpen ? 1005 : undefined}
      footer={false}
      title={modalTitle}
      destroyOnHidden
    >
      <KnowledgeOperateForm onClose={handleClose} />
    </Modal>
  );
};
