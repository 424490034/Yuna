/**
 * MultiSelectActionBar — 多选模式底部操作栏。
 *
 * 当 isMultiSelectMode === true 时固定在消息列表底部，
 * 显示"已选 N 条" + "删除选中" + "取消"。
 * 删除操作前弹出确认弹窗（antd Modal.confirm）。
 */

import React, { useCallback, type JSX } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { SaveOutlined, CopyOutlined } from '@ant-design/icons';
// info 主题化反馈实例（modal 跟随局部主题，避免静态调用逃逸 Provider）
import { useAiSharedStatic } from '../providers/useAiSharedStatic';

// info 操作栏容器 — 固定在底部，圆角药丸风格
const ActionBarContainer = styled.div`
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  margin: 0 12px 12px;
  background: var(--card);
  border: 0.5px solid var(--border-color);
  border-radius: 99px;
  box-shadow: 0 1px 5px rgba(15, 23, 42, 0.08);
  z-index: 10;
`;

// info 已选数量文本
const SelectedCountText = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
  padding-left: 8px;
`;

// info 按钮行
const ButtonRow = styled.div`
  display: flex;
  gap: 8px;
`;

// info 操作按钮基础样式
const ActionButton = styled.button<{ isDanger?: boolean }>`
  padding: 6px 16px;
  border: 0.5px solid ${({ isDanger }) => (isDanger ? 'var(--error)' : 'var(--border-color)')};
  border-radius: 99px;
  background: ${({ isDanger }) => (isDanger ? 'var(--error)' : 'transparent')};
  color: ${({ isDanger }) => (isDanger ? 'var(--text-on-primary)' : 'var(--text-secondary)')};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    opacity: 0.85;
  }

  &:active {
    transform: scale(0.97);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

// info MultiSelectActionBar Props
interface MultiSelectActionBarProps {
  // info 已选数量
  selectedCount: number;
  // info 删除回调
  onDelete: () => void;
  // info 取消回调
  onCancel: () => void;
  // info 保存选中回调（可选）
  onSaveSelected?: () => void;
  // info 复制选中回调（可选）
  onCopySelected?: () => void;
}

/**
 * MultiSelectActionBar — 多选模式底部操作栏。
 */
export function MultiSelectActionBar({
  selectedCount,
  onDelete,
  onCancel,
  onSaveSelected,
  onCopySelected,
}: MultiSelectActionBarProps): JSX.Element {
  // info 主题化弹框实例（跟随局部主题）
  const { modal } = useAiSharedStatic();

  // info 删除处理 — 先弹出确认弹窗
  const handleDelete = useCallback(() => {
    if (selectedCount === 0) return;

    modal.confirm({
      title: '确认删除',
      content: `确定要删除选中的 ${selectedCount} 条消息吗？此操作不可撤销。`,
      okButtonProps: { danger: true },
      okText: '删除',
      cancelText: '取消',
      centered: true,
      onOk: () => {
        onDelete();
      },
    });
  }, [selectedCount, onDelete, modal]);

  return (
    <ActionBarContainer>
      <SelectedCountText>已选 {selectedCount} 条</SelectedCountText>
      <ButtonRow>
        {onSaveSelected && (
          <ActionButton onClick={onSaveSelected} disabled={selectedCount === 0}>
            <SaveOutlined /> 保存选中
          </ActionButton>
        )}
        {onCopySelected && (
          <ActionButton onClick={onCopySelected} disabled={selectedCount === 0}>
            <CopyOutlined /> 复制选中
          </ActionButton>
        )}
        <ActionButton isDanger onClick={handleDelete} disabled={selectedCount === 0}>
          删除选中
        </ActionButton>
        <ActionButton onClick={onCancel}>
          取消
        </ActionButton>
      </ButtonRow>
    </ActionBarContainer>
  );
}