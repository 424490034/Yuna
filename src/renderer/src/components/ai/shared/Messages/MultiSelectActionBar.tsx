/**
 * MultiSelectActionBar — 多选模式底部操作栏。
 *
 * 当 isMultiSelectMode === true 时固定在消息列表底部，
 * 显示"已选 N 条" + "删除选中" + "取消"，对齐 cherry-studio MultiSelectActionBar。
 */

import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 操作栏容器 — 固定在底部
const ActionBarContainer = styled.div`
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  background: ${Color.LayoutBackground};
  border-top: 1px solid ${Color.BorderColor};
  z-index: 10;
`;

// info 已选数量文本
const SelectedCountText = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

// info 按钮行
const ButtonRow = styled.div`
  display: flex;
  gap: 8px;
`;

// info 操作按钮基础样式
const ActionButton = styled.button<{ isDanger?: boolean }>`
  padding: 6px 16px;
  border: 1px solid ${({ isDanger }) => (isDanger ? Color.Error : Color.BorderColor)};
  border-radius: 6px;
  background: ${({ isDanger }) => (isDanger ? Color.Error : 'transparent')};
  color: ${({ isDanger }) => (isDanger ? '#fff' : Color.TextSecondary)};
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
}

/**
 * MultiSelectActionBar — 多选模式底部操作栏。
 */
export function MultiSelectActionBar({
  selectedCount,
  onDelete,
  onCancel,
}: MultiSelectActionBarProps): JSX.Element {
  // info 删除处理
  const handleDelete = useCallback(() => {
    if (selectedCount === 0) return;
    onDelete();
  }, [selectedCount, onDelete]);

  return (
    <ActionBarContainer>
      <SelectedCountText>已选 {selectedCount} 条</SelectedCountText>
      <ButtonRow>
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