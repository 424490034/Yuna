/**
 * SessionGroupSection 组件
 * 按 Agent 分组展示会话列表
 */
import { memo, useCallback } from 'react';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons';
import type { AgentSummary } from '../../../types/agent';
import type { ChatSession } from '../../../stores/chat';
import type { SessionGroup } from '../utils/toolbar-helpers';
import { getSessionDisplayName, formatRelativeTime } from '../utils/toolbar-helpers';
import {
  AgentGroupLabel,
  SessionItemActionButton,
  SessionItemButton,
  SessionItemRow,
  SessionItemText,
  SessionItemTime,
} from '../ChatToolbarStyles';

/* Session 分组渲染组件 */
export const SessionGroupSection = memo(function SessionGroupSection({
  group,
  currentSessionKey,
  sessionLabels,
  sessionLastActivity,
  agents,
  onSwitch,
  onRename,
  onDelete,
}: {
  /* 分组数据 */
  group: SessionGroup;
  /* 当前会话标识 */
  currentSessionKey: string;
  /* 会话标签映射 */
  sessionLabels: Record<string, string>;
  /* 会话最后活动时间映射 */
  sessionLastActivity: Record<string, number>;
  /* Agent 列表 */
  agents: AgentSummary[];
  /* 切换会话回调 */
  onSwitch: (key: string) => void;
  /* 重命名会话回调 */
  onRename: (session: ChatSession, label: string) => void;
  /* 删除会话回调 */
  onDelete: (session: ChatSession, label: string) => void;
}) {
  /* 同一 agent 只有一个 session 时不显示分组标题 */
  const showGroupLabel = group.sessions.length > 1 || agents.length > 1;
  const agentInfo = agents.find((a) => a.id === group.agentId);

  /* 触发会话重命名 */
  const handleRenameClick = useCallback((session: ChatSession, label: string) => {
    onRename(session, label);
  }, [onRename]);

  /* 触发会话删除 */
  const handleDeleteClick = useCallback((session: ChatSession, label: string) => {
    onDelete(session, label);
  }, [onDelete]);

  return (
    <div>
      {showGroupLabel && (
        <AgentGroupLabel>
          {agentInfo?.name ?? group.agentId}
        </AgentGroupLabel>
      )}
      {group.sessions.map((session) => {
        const isActive = session.key === currentSessionKey;
        const label = getSessionDisplayName(session, sessionLabels);
        const lastActivity = sessionLastActivity[session.key] ?? session.updatedAt;

        return (
          <SessionItemRow key={session.key} $active={isActive}>
            <SessionItemButton
              $active={isActive}
              onClick={() => {
                if (!isActive) onSwitch(session.key);
              }}
              aria-current={isActive ? 'page' : undefined}
            >
              <SessionItemText>{label}</SessionItemText>
              {lastActivity ? (
                <SessionItemTime>
                  {formatRelativeTime(lastActivity)}
                </SessionItemTime>
              ) : null}
            </SessionItemButton>
            <SessionItemActionButton
              className="session-item-action"
              title="重命名"
              aria-label={`重命名 ${label}`}
              onClick={() => handleRenameClick(session, label)}
            >
              <EditOutlined style={{ fontSize: 12 }} />
            </SessionItemActionButton>
            <SessionItemActionButton
              className="session-item-action"
              title="删除"
              aria-label={`删除 ${label}`}
              onClick={() => handleDeleteClick(session, label)}
            >
              <DeleteOutlined style={{ fontSize: 12 }} />
            </SessionItemActionButton>
          </SessionItemRow>
        );
      })}
    </div>
  );
});
