import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 标题栏容器
export const ToolbarHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background-color: ${Color.EdgePanelBackground};
  border-bottom: 1px solid ${Color.EdgeWhiteAlpha08};
  flex-shrink: 0;
  min-height: 52px;
`;

// info 标题文字
export const ToolbarTitle = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.EdgeWhiteAlpha82};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
  margin-right: 8px;
`;

// info 右侧操作按钮组
export const ToolbarActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

// info 通用图标按钮
export const IconButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background-color: transparent;
  color: ${Color.EdgeWhiteAlpha55};
  cursor: pointer;
  font-size: ${FontSize.Large};

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
    color: ${Color.EdgeWhiteAlpha82};
  }
`;

// info Popover 容器
export const PopoverContainer = styled.div`
  width: 280px;
  max-height: 444px;
  display: flex;
  flex-direction: column;
`;

// info 搜索栏
export const SearchWrapper = styled.div`
  padding: 8px 8px 4px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 会话列表容器（最大高度 400px，滚动）
export const SessionList = styled.div`
  flex: 1;
  overflow-y: auto;
  max-height: 400px;
  padding: 0 4px 4px;

  // info 隐藏滚动条（暗色风格）
  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background-color: ${Color.EdgeWhiteAlpha10};
    border-radius: 2px;
  }
`;

// info 会话列表项
export const SessionItem = styled.div<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  padding: 8px 8px;
  border-radius: 6px;
  cursor: pointer;
  background-color: ${({ $active }) =>
    $active ? Color.EdgeWhiteAlpha10 : 'transparent'};
  color: ${Color.EdgeWhiteAlpha82};
  transition: background-color 150ms ease;
  gap: 8px;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

// info 会话项文本区
export const SessionItemContent = styled.div`
  flex: 1;
  min-width: 0;
  overflow: hidden;
`;

// info 会话标题
export const SessionItemTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.EdgeWhiteAlpha82};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 会话元信息（时间 + 消息数）
export const SessionItemMeta = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.EdgeWhiteAlpha45};
  margin-top: 2px;
`;

// info 会话项操作按钮组（hover 显示）
export const SessionItemActions = styled.div`
  display: none;
  gap: 2px;
  flex-shrink: 0;

  ${SessionItem}:hover & {
    display: flex;
  }
`;

// info 空态 / 无结果提示
export const EmptyHint = styled.div`
  padding: 24px 16px;
  text-align: center;
  color: ${Color.EdgeWhiteAlpha45};
  font-size: ${FontSize.Small};
`;

// info 加载中
export const LoadingHint = styled.div`
  padding: 16px;
  text-align: center;
  color: ${Color.EdgeWhiteAlpha45};
  font-size: ${FontSize.Small};
`;