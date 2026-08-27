// info ConversationToolbar — 通用 AI 标题栏组件
// info 包含：标题文字 + 历史会话 popover（搜索/列表/删除/重命名）+ 新建会话 + 关闭按钮
// info 与 useEdgeConversationSessions 配合使用，位于 UnifiedAiChatPanel 顶部

import { useMemo, type JSX } from 'react';
import { Popover } from 'antd';
import { HistoryOutlined, PlusOutlined, CloseOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons';
import { useAiSharedThemeContext } from '../providers/AiSharedThemeProvider';
import { Theme } from '../../../../consts/theme';
import {
  ToolbarHeader,
  ToolbarTitle,
  ToolbarActions,
  IconButton,
} from './styles';
import {
  SessionsPopover,
  type SessionsPopoverItem,
} from './components/SessionsPopover';

// info ConversationToolbar Props（对齐 useEdgeConversationSessions 的 EdgeConversationSessions 接口）
export interface ConversationToolbarProps {
  // info 显示标题
  title: string;
  // info 历史会话列表
  sessions: SessionsPopoverItem[];
  // info 当前活跃会话 ID
  activeSessionId: string | null;
  // info 加载状态
  loading?: boolean;
  // info 切换会话
  onSelect: (id: string) => void;
  // info 新建会话
  onNew: () => void;
  // info 删除会话（可选）
  onDelete?: (id: string) => void;
  // info 重命名会话（可选）
  onRename?: (id: string, title: string) => void;
  // info 清除全部会话（可选）
  onClearAll?: () => void;
  // info 关闭面板
  onClose?: () => void;
}

export function ConversationToolbar(props: ConversationToolbarProps): JSX.Element {
  const {
    title,
    sessions,
    activeSessionId,
    loading,
    onSelect,
    onNew,
    onDelete,
    onRename,
    onClearAll,
    onClose,
  } = props;

  // info 主题切换
  const { theme, themeClassName, updateTheme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;

  // info 历史会话 popover 内容
  const popoverContent = useMemo(
    () => (
      <SessionsPopover
        sessions={sessions}
        activeSessionId={activeSessionId}
        loading={loading ?? false}
        onSelect={onSelect}
        onDelete={onDelete}
        onRename={onRename}
        onClearAll={onClearAll}
      />
    ),
    [sessions, activeSessionId, loading, onSelect, onDelete, onRename, onClearAll],
  );

  return (
    <ToolbarHeader>
      {/* info 标题文字 */}
      <ToolbarTitle title={title}>{title || 'AI 助手'}</ToolbarTitle>

      {/* info 右侧操作按钮组 */}
      <ToolbarActions>
        {/* info 主题切换按钮 — 浅色/深色 */}
        <IconButton
          type="button"
          aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          title={isDark ? '浅色模式' : '深色模式'}
          onClick={updateTheme}
        >
          {isDark ? <SunOutlined /> : <MoonOutlined />}
        </IconButton>

        {/* info 历史会话（Popover）— overlayClassName 携带主题类名，使挂载到 body 的浮层同样解析 CSS 变量 */}
        <Popover
          content={popoverContent}
          trigger="click"
          placement="bottomRight"
          arrow={false}
          overlayClassName={themeClassName}
          overlayStyle={{ padding: 0 }}
          overlayInnerStyle={{ padding: 0, borderRadius: 8 }}
        >
          <IconButton
            type="button"
            aria-label="历史会话"
            title="历史会话"
          >
            <HistoryOutlined />
          </IconButton>
        </Popover>

        {/* info 新建会话 */}
        <IconButton
          type="button"
          aria-label="新建会话"
          title="新建会话"
          onClick={onNew}
        >
          <PlusOutlined />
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
      </ToolbarActions>
    </ToolbarHeader>
  );
}