import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 标题栏容器
// info 使用 card 背景 + 底部细边框
export const ToolbarHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  background: var(--card);
  border-bottom: 0.5px solid var(--border-color);
  flex-shrink: 0;
  min-height: 48px;
`;

// info 标题文字
export const ToolbarTitle = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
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
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.Large};
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background-color: var(--edge-white-alpha-10);
    color: var(--text-primary);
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

  // info 搜索框自适应宽度
  & > :first-child {
    flex: 1;
  }
`;

// info 底部清除全部栏
export const PopoverFooter = styled.div`
  padding: 4px 8px 8px;
  flex-shrink: 0;
  border-top: 0.5px solid var(--border-color);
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
    background-color: var(--edge-white-alpha-10);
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
    $active ? 'var(--edge-white-alpha-10)' : 'transparent'};
  color: var(--text-primary);
  transition: background-color 150ms ease;
  gap: 8px;

  &:hover {
    background-color: var(--edge-white-alpha-10);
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
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 会话元信息（时间 + 消息数）
export const SessionItemMeta = styled.div`
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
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
  color: var(--text-secondary);
  font-size: ${FontSize.Small};
`;

// info 加载中
export const LoadingHint = styled.div`
  padding: 16px;
  text-align: center;
  color: var(--text-secondary);
  font-size: ${FontSize.Small};
`;