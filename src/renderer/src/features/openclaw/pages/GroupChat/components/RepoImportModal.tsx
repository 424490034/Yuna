/**
 * 仓库导入对话框组件
 * 独立Modal包裹RepoImportPanel，作为角色管理面板的仓库导入入口
 * 参照产品需求文档US-F11-002：从角色管理面板导入
 */
import React, { useCallback } from 'react';
import { Modal } from '../../../../../components/Modal';
import { useRoleStore } from '../stores/roleStore';
import { RepoImportPanel } from './RepoImportPanel';

/* 仓库导入对话框组件 */
export const RepoImportModal: React.FC = () => {
  /* Store */
  const isRepoImportDialogVisible = useRoleStore(
    (s) => s.isRepoImportDialogVisible,
  );
  const hideRepoImportDialog = useRoleStore((s) => s.hideRepoImportDialog);

  /* 关闭弹窗 */
  const handleCancel = useCallback(() => {
    hideRepoImportDialog();
  }, [hideRepoImportDialog]);

  return (
    <Modal
      title="从仓库导入角色"
      open={isRepoImportDialogVisible}
      onCancel={handleCancel}
      footer={null}
      width={640}
    >
      <RepoImportPanel />
    </Modal>
  );
};
