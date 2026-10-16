/**
 * 文件共享浏览器 — 新建文件夹模态框
 * 使用 antd Modal + Input 替代原生实现
 */
import React, { useCallback, useState } from 'react';
import { Modal, Input, Button } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../styles/FontSize';
import { useCreateFolder } from '../apis/fileShare';

type NewFolderModalProps = {
  /** 当前 baseUrl（用于构建 API 路径） */
  baseUrl: string;
  /** 是否显示 */
  visible: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 创建成功后回调 */
  onSuccess: () => void;
};

export const NewFolderModal: React.FC<NewFolderModalProps> = ({
  baseUrl,
  visible,
  onClose,
  onSuccess,
}) => {
  const [folderName, setFolderName] = useState('');
  const [{ loading }, execute] = useCreateFolder();

  /** 确认创建文件夹 */
  const handleConfirm = useCallback(async () => {
    const name = folderName.trim();
    if (!name) {
      return;
    }

    try {
      await execute({
        data: { folderName: name, baseUrl },
      });
      setFolderName('');
      onSuccess();
    } catch {
      // 错误由 useRequest 处理
    }
  }, [folderName, baseUrl, execute, onSuccess]);

  /** 取消操作 */
  const handleCancel = useCallback(() => {
    setFolderName('');
    onClose();
  }, [onClose]);

  /** 键盘 Enter 触发确认 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        handleConfirm();
      }
    },
    [handleConfirm],
  );

  return (
    <Modal
      title="新建文件夹"
      open={visible}
      onCancel={handleCancel}
      footer={[
        <Button key="cancel" onClick={handleCancel}>
          取消
        </Button>,
        <Button
          key="confirm"
          type="primary"
          loading={loading}
          disabled={!folderName.trim()}
          onClick={handleConfirm}
        >
          {loading ? '创建中...' : '确定'}
        </Button>,
      ]}
      destroyOnClose
    >
      <FieldWrapper>
        <FieldLabel>文件夹名称:</FieldLabel>
        <Input
          value={folderName}
          onChange={(e) => setFolderName(e.target.value)}
          placeholder="请输入文件夹名称"
          autoFocus
          onKeyDown={handleKeyDown}
        />
      </FieldWrapper>
    </Modal>
  );
};

/** 表单字段容器 */
const FieldWrapper = styled.div`
  margin-bottom: 8px;
`;

/** 表单字段标签 */
const FieldLabel = styled.label`
  display: block;
  font-size: ${FontSize.Medium};
  margin-bottom: 8px;
`;
