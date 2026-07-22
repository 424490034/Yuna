import styled from 'styled-components';
import { Button } from 'antd';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';

// info 列表容器
export const ItemListWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
`;

// info 批量操作工具栏
export const BatchToolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: ${Color.Primary}08;
  border: 1px solid ${Color.Primary}20;
  border-radius: 8px;
`;

export const BatchInfo = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
  font-weight: 500;
`;

export const BatchButton = styled(Button)`
  flex-shrink: 0;
`;

// info 列表表头
export const ListHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 0;
  padding: 8px 4px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  border-bottom: 1px solid ${Color.BorderColor || 'rgba(0,0,0,0.06)'};
`;

export const HeaderCell = styled.div`
  font-weight: 500;
  white-space: nowrap;
`;

// info 虚拟滚动容器
export const VirtualListContainer = styled.div`
  max-height: 480px;
  overflow-y: auto;
  position: relative;

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(0, 0, 0, 0.15);
    border-radius: 3px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
`;

// info 虚拟滚动内部列表
export const VirtualListInner = styled.div`
  position: relative;
  width: 100%;
`;

// info 虚拟行
export const VirtualRow = styled.div<{ isSelected: boolean }>`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0;
  padding: 0 4px;
  border-bottom: 1px solid ${Color.BorderColor || 'rgba(0,0,0,0.04)'};
  cursor: pointer;
  transition: background 0.2s ease;
  box-sizing: border-box;

  &:hover {
    background: rgba(255, 255, 255, 0.8);
  }

  ${({ isSelected }) =>
    isSelected &&
    `
    background: ${Color.Primary}06;
  `}
`;

// info 列：复选框
export const CheckboxCell = styled.div`
  width: 40px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 列：类型图标
export const TypeCell = styled.div`
  width: 40px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 列：名称和路径
export const InfoCell = styled.div`
  flex: 1;
  min-width: 0;
  padding: 0 8px;
`;

export const ItemName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 500;
  color: ${Color.TextColor};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

export const ItemPath = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
`;

// info 列：状态和进度
export const StatusCell = styled.div`
  width: 180px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 0 8px;
`;

export const ChunkCount = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  white-space: nowrap;
`;

// info 列：操作按钮
export const ActionCell = styled.div`
  width: 120px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 8px;
`;

export const DeleteButton = styled(Button)`
  color: ${Color.TextSecondary};
  opacity: 0.5;
  transition: all 0.2s ease;

  &:hover {
    color: ${Color.Error || '#ff4d4f'} !important;
    opacity: 1;
  }
`;

export const PreviewButton = styled(Button)`
  color: ${Color.TextSecondary};
  opacity: 0.5;
  transition: all 0.2s ease;

  &:hover {
    color: ${Color.Primary} !important;
    opacity: 1;
  }
`;

// info 展开行（分块列表）
export const ExpandedRow = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  padding: 8px 12px 8px 48px;
  background: ${Color.Primary}04;
  border-bottom: 1px solid ${Color.BorderColor || 'rgba(0,0,0,0.04)'};
  box-sizing: border-box;
`;

// info 底部加载更多指示器
export const LoadMoreIndicator = styled.div`
  text-align: center;
  padding: 12px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;