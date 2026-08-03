// info ChatShellHeader - Shell 模式下的顶部栏
// info 替代旧版 ConversationToolbar，移除了历史 Popover 和新建按钮（新建移到左侧栏）
// info 包含：标题 + AiDisplayToggle（左侧常驻）+ 右侧面板快捷按钮 + 主题切换 + 关闭

import styled from 'styled-components';
import { CloseOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { useAiSharedThemeContext } from '../providers/AiSharedThemeProvider';
import { Theme } from '../../../../consts/theme';
import { useRightPanel } from '../RightPanel/RightPanelProvider';
import { AiDisplayToggle } from '../AiDisplayToggle';
import type { ReactNode } from 'react';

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

// info 中间区域 — 右侧面板快捷按钮组
const HeaderCenter = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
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
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--edge-white-alpha-10);
    color: var(--text-primary);
  }
`;

// info 右侧面板快捷按钮（仅 icon 展示，label 通过 title tooltip 呈现）
const ShortcutButton = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background-color: ${({ $active }) =>
    $active ? 'var(--edge-white-alpha-10)' : 'transparent'};
  color: ${({ $active }) =>
    $active ? 'var(--text-primary)' : 'var(--text-secondary)'};
  cursor: pointer;
  font-size: ${FontSize.Small};
  font-weight: ${({ $active }) =>
    $active ? FontWeight.Medium : FontWeight.Regular};
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--edge-white-alpha-10);
    color: var(--text-primary);
  }

  & svg {
    width: 14px;
    height: 14px;
  }
`;

// info ChatShellHeader Props
export interface ChatShellHeaderProps {
  // info 显示标题
  title: string;
  // info 关闭面板回调（可选）
  onClose?: () => void;
  // info 右侧面板快捷按钮（可选，由外部通过 RightPanelProvider 提供）
  // info 如果未提供，则直接从 RightPanelProvider 读取 capabilities 渲染
  shortcuts?: ReactNode;
  // info 是否展示思考过程（可选，提供后左侧常驻渲染 AiDisplayToggle）
  showThinking?: boolean;
  // info 是否展示工具调用（可选，提供后左侧常驻渲染 AiDisplayToggle）
  showTools?: boolean;
  // info 切换思考展示（可选，提供后左侧常驻渲染 AiDisplayToggle）
  onToggleThinking?: () => void;
  // info 切换工具展示（可选，提供后左侧常驻渲染 AiDisplayToggle）
  onToggleTools?: () => void;
}

/**
 * ChatShellHeader - Shell 模式下的顶部栏。
 *
 * 包含：标题 + AiDisplayToggle（左侧常驻）+ 右侧面板快捷按钮 + 主题切换 + 关闭按钮。
 * 右侧面板快捷按钮通过 RightPanelProvider 的 capabilities 自动渲染。
 * AiDisplayToggle 由外部通过 showThinking/showTools/onToggleThinking/onToggleTools 注入。
 */
export function ChatShellHeader({
  title,
  onClose,
  shortcuts,
  showThinking,
  showTools,
  onToggleThinking,
  onToggleTools,
}: ChatShellHeaderProps): React.JSX.Element {
  // info 主题切换
  const { theme, updateTheme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;

  // info 右侧面板快捷按钮
  const { togglePanel, activePanelId, capabilities } = useRightPanel();

  // info 仅切换 AI 面板局部主题，不再回写全局 OpenClaw 主题
  const handleToggleTheme = () => {
    updateTheme();
  };

  return (
    <HeaderContainer>
      <HeaderTitle title={title}>{title || 'AI 助手'}</HeaderTitle>

      {/* info AiDisplayToggle 左侧常驻（思考/工具显隐切换） */}
      {onToggleThinking && onToggleTools && (
        <AiDisplayToggle
          showThinking={showThinking ?? true}
          showTools={showTools ?? true}
          onToggleThinking={onToggleThinking}
          onToggleTools={onToggleTools}
        />
      )}

      {/* info 右侧面板快捷按钮（能力切换，默认仅展示 icon） */}
      {capabilities.length > 0 && (
        <HeaderCenter>
          {capabilities.map((cap) => (
            <ShortcutButton
              key={cap.id}
              $active={activePanelId === cap.id}
              onClick={() => togglePanel(cap.id)}
              title={cap.label}
            >
              {cap.icon}
            </ShortcutButton>
          ))}
        </HeaderCenter>
      )}

      {shortcuts}

      <HeaderActions>
        {/* info 主题切换 */}
        <IconButton
          type="button"
          aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          title={isDark ? '浅色模式' : '深色模式'}
          onClick={handleToggleTheme}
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
