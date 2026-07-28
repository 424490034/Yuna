// info ChatShellHeader - Shell 模式下的顶部栏
// info 替代旧版 ConversationToolbar，移除了历史 Popover 和新建按钮（新建移到左侧栏）
// info 只保留：标题 + 主题切换 + 关闭

import styled from 'styled-components';
import { CloseOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useAiSharedThemeContext } from '../providers/AiSharedThemeProvider';
import { Theme } from '../../../../consts/theme';
import type { JSX } from 'react';

// info 顶部栏容器
const HeaderContainer = styled.div`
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
const HeaderTitle = styled.span`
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
const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

// info 通用图标按钮
const IconButton = styled.button`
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

// info ChatShellHeader Props
export interface ChatShellHeaderProps {
  // info 显示标题
  title: string;
  // info 关闭面板回调（可选）
  onClose?: () => void;
}

/**
 * ChatShellHeader - Shell 模式下的顶部栏。
 *
 * 仅包含标题 + 主题切换 + 关闭按钮。
 * 历史会话管理和新建会话移至左侧 SessionResourceList。
 */
export function ChatShellHeader({ title, onClose }: ChatShellHeaderProps): JSX.Element {
  // info 主题切换
  const { theme, updateTheme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;

  return (
    <HeaderContainer>
      <HeaderTitle title={title}>{title || 'AI 助手'}</HeaderTitle>

      <HeaderActions>
        {/* info 主题切换 */}
        <IconButton
          type="button"
          aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          title={isDark ? '浅色模式' : '深色模式'}
          onClick={updateTheme}
        >
          {isDark ? <SunOutlined /> : <MoonOutlined />}
        </IconButton>

        {/* info 关闭按钮 */}
        {onClose && (
          <IconButton
            type="button"
            aria-label="关闭面板"
            title="关闭"
            onClick={onClose}
          >
            <CloseOutlined />
          </IconButton>
        )}
      </HeaderActions>
    </HeaderContainer>
  );
}
