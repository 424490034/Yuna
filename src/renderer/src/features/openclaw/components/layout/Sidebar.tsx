/**
 * Sidebar 组件
 * OpenClaw 模块的导航侧边栏
 * 使用 styled-components 和 antd Design Token
 */
import { useMemo, useCallback, useRef, useState } from 'react';
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  MessageOutlined,
  PlusOutlined,
  RightOutlined,
  RobotOutlined,
  ToolOutlined,
  BarChartOutlined,
  ClockCircleOutlined,
  SettingOutlined,
  ControlOutlined,
  TeamOutlined,
  BulbOutlined,
  CloseOutlined,
  LinkOutlined,
  PictureOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import {
  SidebarContainer,
  LogoArea,
  LogoText,
  NavMenu,
  NavItemButton,
  IconWrapper,
  LabelText,
  HistorySection,
  HistoryHeader,
  HistoryNewButton,
  HistoryBucket,
  HistoryBucketButton,
  HistoryBucketIcon,
  HistoryList,
  HistoryItemRow,
  HistoryItemButton,
  HistoryItemMeta,
  HistoryAgentBadge,
  HistoryChannelBadge,
  HistoryItemTitle,
  HistoryItemPreview,
  HistoryItemActions,
  HistoryActionButton,
  HistoryEditRow,
  HistoryEditInput,
  HistoryEmptyText,
} from './SidebarStyles';
import { useSettingsStore } from '../../stores/settings';
import { useChatStore, type ChatSession } from '../../stores/chat';
import { useAgentsStore } from '../../stores/agents';
import { useSettingsEdit } from '../../apis/settings';
import { CHANNEL_NAMES } from '../../types/channel';
import { useMessage } from '../../../../hooks/useMessage';
import { shouldIncludeSessionInSidebarList } from '../../stores/chat/session-key-utils';
import { groupSessionsByWorkspace } from './session-buckets';
import { isDefaultWorkspacePath } from '../../lib/workspace-context';

/* Sidebar 组件属性 */
interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  collapsed?: boolean;
}

/* 导航项类型 */
interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

/* 初始工作区会话显示数量 */
const INITIAL_WORKSPACE_SESSION_LIMIT = 5;
const WORKSPACE_SESSION_LIMIT_INCREMENT = 5;

/* 从会话 key 获取 Agent ID */
function getAgentIdFromSessionKey(sessionKey: string): string {
  if (!sessionKey.startsWith('agent:')) return 'main';
  const [, agentId] = sessionKey.split(':');
  return agentId || 'main';
}

/* 获取会话的频道显示名（排除 webchat 桌面端默认频道） */
function getSessionChannelName(session: ChatSession): string | null {
  if (!session.channel || session.channel === 'webchat') return null;
  return (
    CHANNEL_NAMES[session.channel as keyof typeof CHANNEL_NAMES] ??
    session.channel
  );
}

/* 获取会话显示名称 */
function getHistorySessionLabel(
  session: ChatSession,
  sessionLabels: Record<string, string>,
): string {
  return (
    sessionLabels[session.key] ||
    session.label ||
    session.derivedTitle ||
    session.displayName ||
    session.key
  );
}

/* 主侧边栏组件 */
export function Sidebar({
  activeTab,
  onTabChange,
  collapsed = false,
}: SidebarProps) {
  /* 开发者模式状态 */
  const devModeUnlocked = useSettingsStore((state) => state.devModeUnlocked);
  const sessions = useChatStore((state) => state.sessions);
  /**
   * 侧边栏实际展示的会话列表（PR #1162）
   * 隐藏通过"新建会话"在 renderer 端创建的占位会话（createdLocally=true），
   * 直到首条消息触发后端 ACP 会话创建并清除该标记。
   */
  const sidebarSessions = useMemo(
    () =>
      sessions.filter((session) => shouldIncludeSessionInSidebarList(session)),
    [sessions],
  );
  const currentSessionKey = useChatStore((state) => state.currentSessionKey);
  const sessionLabels = useChatStore((state) => state.sessionLabels);
  const sessionLastActivity = useChatStore(
    (state) => state.sessionLastActivity,
  );
  const messages = useChatStore((state) => state.messages);
  const switchSession = useChatStore((state) => state.switchSession);
  const newSession = useChatStore((state) => state.newSession);
  const deleteSession = useChatStore((state) => state.deleteSession);
  const renameSession = useChatStore((state) => state.renameSession);
  const agents = useAgentsStore((state) => state.agents);
  const { success, error, confirm } = useMessage();

  const { setSidebarCollapsed } = useSettingsStore();

  const [editingSessionKey, setEditingSessionKey] = useState<string | null>(
    null,
  );
  const [editingLabel, setEditingLabel] = useState('');
  const [editingWorkspacePath, setEditingWorkspacePath] = useState<
    string | null
  >(null);
  const [editingWorkspaceLabel, setEditingWorkspaceLabel] = useState('');
  const [collapsedWorkspaceGroups, setCollapsedWorkspaceGroups] = useState<
    Record<string, boolean>
  >({});
  const [workspaceVisibleSessionCounts, setWorkspaceVisibleSessionCounts] =
    useState<Record<string, number>>({});

  /* 设置编辑 hook */
  const [, settingsEditFetch] = useSettingsEdit();
  const settingsEditFetchRef = useRef(settingsEditFetch);
  settingsEditFetchRef.current = settingsEditFetch;

  /** 侧边栏折叠切换处理函数（同步持久化到后端 API） */
  const handleToggleSidebar = useCallback(() => {
    const nextCollapsed = !collapsed;
    setSidebarCollapsed(nextCollapsed);
    settingsEditFetchRef
      .current({ data: { sidebarCollapsed: nextCollapsed } })
      .catch(() => {});
  }, [collapsed, setSidebarCollapsed]);

  const workspaceLabels = useSettingsStore((state) => state.workspaceLabels);

  /* Agent 名称映射 */
  const agentNameById = useMemo(
    () =>
      Object.fromEntries((agents ?? []).map((agent) => [agent.id, agent.name])),
    [agents],
  );

  /* 会话工作区分组 */
  const workspaceSessionGroups = useMemo(
    () =>
      groupSessionsByWorkspace(
        sidebarSessions,
        sessionLastActivity,
        '默认工作区',
        undefined,
        workspaceLabels,
      ),
    [sidebarSessions, sessionLastActivity, workspaceLabels],
  );

  /* 切换工作区分组展开状态 */
  const toggleWorkspaceGroup = useCallback((workspacePath: string) => {
    setCollapsedWorkspaceGroups((current) => ({
      ...current,
      [workspacePath]: !(current[workspacePath] ?? false),
    }));
  }, []);

  /* 加载更多工作区会话 */
  const loadMoreWorkspaceSessions = useCallback((workspacePath: string) => {
    setWorkspaceVisibleSessionCounts((current) => ({
      ...current,
      [workspacePath]:
        (current[workspacePath] ?? INITIAL_WORKSPACE_SESSION_LIMIT) +
        WORKSPACE_SESSION_LIMIT_INCREMENT,
    }));
  }, []);

  /* 开始重命名工作区 */
  const handleStartWorkspaceRename = useCallback(
    (workspacePath: string, currentLabel: string) => {
      setEditingWorkspacePath(workspacePath);
      setEditingWorkspaceLabel(currentLabel);
    },
    [],
  );

  /* 提交工作区重命名 */
  const handleWorkspaceRenameSubmit = useCallback(() => {
    if (editingWorkspacePath && editingWorkspaceLabel.trim()) {
      useSettingsStore
        .getState()
        .setWorkspaceLabel(editingWorkspacePath, editingWorkspaceLabel.trim());
    }
    setEditingWorkspacePath(null);
  }, [editingWorkspacePath, editingWorkspaceLabel]);

  /* 取消工作区重命名 */
  const handleWorkspaceRenameCancel = useCallback(() => {
    setEditingWorkspacePath(null);
  }, []);

  /* 工作区重命名键盘事件 */
  const handleWorkspaceRenameKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleWorkspaceRenameSubmit();
      } else if (event.key === 'Escape') {
        handleWorkspaceRenameCancel();
      }
    },
    [handleWorkspaceRenameCancel, handleWorkspaceRenameSubmit],
  );

  /* 新建对话并进入 Chat */
  const handleNewChat = useCallback(() => {
    if (messages.length > 0) {
      newSession();
    }
    onTabChange('chat');
  }, [messages.length, newSession, onTabChange]);

  /* 切换历史会话 */
  const handleSwitchHistorySession = useCallback(
    (sessionKey: string) => {
      if (sessionKey !== currentSessionKey) {
        switchSession(sessionKey);
      }
      onTabChange('chat');
    },
    [currentSessionKey, onTabChange, switchSession],
  );

  /* 开始重命名会话 */
  const handleStartRename = useCallback(
    (session: ChatSession) => {
      setEditingSessionKey(session.key);
      setEditingLabel(getHistorySessionLabel(session, sessionLabels));
    },
    [sessionLabels],
  );

  /* 取消重命名会话 */
  const handleCancelRename = useCallback(() => {
    setEditingSessionKey(null);
    setEditingLabel('');
  }, []);

  /* 提交重命名会话 */
  const handleSubmitRename = useCallback(async () => {
    if (!editingSessionKey) return;
    const label = editingLabel.trim();
    if (!label) {
      handleCancelRename();
      return;
    }
    try {
      await renameSession(editingSessionKey, label);
      success('会话已重命名');
      handleCancelRename();
    } catch (err) {
      error(err instanceof Error ? err.message : '会话重命名失败');
    }
  }, [
    editingLabel,
    editingSessionKey,
    error,
    handleCancelRename,
    renameSession,
    success,
  ]);

  /* 处理重命名快捷键 */
  const handleRenameKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void handleSubmitRename();
      } else if (event.key === 'Escape') {
        handleCancelRename();
      }
    },
    [handleCancelRename, handleSubmitRename],
  );

  /* 删除历史会话 */
  const handleDeleteHistorySession = useCallback(
    (session: ChatSession, label: string) => {
      confirm({
        title: '删除会话',
        content: `确认删除「${label}」吗？该操作会清理本地会话记录。`,
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        onOk: async () => {
          try {
            await deleteSession(session.key);
            success('会话已删除');
          } catch (err) {
            error(err instanceof Error ? err.message : '会话删除失败');
          }
        },
      });
    },
    [confirm, deleteSession, error, success],
  );

  /* 导航菜单项 */
  const navItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      {
        id: 'chat',
        label: '对话',
        icon: <MessageOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'groupChat',
        label: '群聊',
        icon: <TeamOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'agents',
        label: '智能体',
        icon: <RobotOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'subagentsMonitor',
        label: '子智能体监控',
        icon: <EyeOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'skills',
        label: '技能',
        icon: <ToolOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'channels',
        label: '渠道',
        icon: <BarChartOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'bindings',
        label: '绑定',
        icon: <LinkOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'cron',
        label: '定时任务',
        icon: <ClockCircleOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'dreams',
        label: '梦境',
        icon: <BulbOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'models',
        label: '模型',
        icon: <BarChartOutlined style={{ fontSize: 20 }} />,
      },
      {
        id: 'imageGeneration',
        label: '图片生成',
        icon: <PictureOutlined style={{ fontSize: 20 }} />,
      },
    ];

    /* 开发者模式下显示总控台菜单 */
    if (devModeUnlocked) {
      items.push({
        id: 'controlPanel',
        label: '总控台',
        icon: <ControlOutlined style={{ fontSize: 20 }} />,
      });
    }

    // items.push({
    //   id: 'setup',
    //   label: '初始化',
    //   icon: <RocketOutlined style={{ fontSize: 20 }} />,
    // });

    items.push({
      id: 'settings',
      label: '设置',
      icon: <SettingOutlined style={{ fontSize: 20 }} />,
    });

    return items;
  }, [devModeUnlocked]);

  return (
    <SidebarContainer $collapsed={collapsed}>
      {/* Logo 区域 */}
      <LogoArea $collapsed={collapsed}>
        <LogoText
          onClick={handleToggleSidebar}
          aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
          aria-expanded={!collapsed}
        >
          {collapsed ? 'OC' : 'OpenClaw'}
        </LogoText>
      </LogoArea>

      {/* 导航菜单 */}
      <NavMenu>
        {!collapsed && (
          <HistoryNewButton onClick={handleNewChat}>
            <IconWrapper>
              <PlusOutlined style={{ fontSize: 16 }} />
            </IconWrapper>
            <LabelText>新建对话</LabelText>
          </HistoryNewButton>
        )}
        {navItems.map((item) => (
          <NavItemButton
            key={item.id}
            onClick={() => onTabChange(item.id)}
            $active={activeTab === item.id}
            $collapsed={collapsed}
            title={collapsed ? item.label : undefined}
            aria-label={item.label}
          >
            <IconWrapper>{item.icon}</IconWrapper>
            {!collapsed && <LabelText>{item.label}</LabelText>}
          </NavItemButton>
        ))}
      </NavMenu>

      {!collapsed && (
        <HistorySection aria-label="历史消息">
          <HistoryHeader>历史消息</HistoryHeader>
          {sidebarSessions.length === 0 ? (
            <HistoryEmptyText>暂无历史对话</HistoryEmptyText>
          ) : (
            workspaceSessionGroups.map((workspaceGroup) => {
              const workspacePath = workspaceGroup.workspacePath;
              const collapsed =
                collapsedWorkspaceGroups[workspacePath] ?? false;
              const visibleCount =
                workspaceVisibleSessionCounts[workspacePath] ??
                INITIAL_WORKSPACE_SESSION_LIMIT;
              const visibleSessions = workspaceGroup.sessions.slice(
                0,
                visibleCount,
              );
              const hiddenCount = Math.max(
                0,
                workspaceGroup.sessions.length - visibleSessions.length,
              );
              const loadMoreCount = Math.min(
                WORKSPACE_SESSION_LIMIT_INCREMENT,
                hiddenCount,
              );

              return (
                <HistoryBucket key={workspacePath}>
                  {/* 工作区重命名模式 */}
                  {editingWorkspacePath === workspacePath ? (
                    <HistoryEditRow>
                      <HistoryEditInput
                        autoFocus
                        aria-label="工作区名称"
                        value={editingWorkspaceLabel}
                        onChange={(event) =>
                          setEditingWorkspaceLabel(event.target.value)
                        }
                        onKeyDown={handleWorkspaceRenameKeyDown}
                        onBlur={() => handleWorkspaceRenameSubmit()}
                        maxLength={50}
                      />
                      <HistoryActionButton
                        title="保存"
                        aria-label="保存工作区名称"
                        onMouseDown={(event) => {
                          event.preventDefault();
                          handleWorkspaceRenameSubmit();
                        }}
                      >
                        <CheckOutlined style={{ fontSize: 12 }} />
                      </HistoryActionButton>
                      <HistoryActionButton
                        title="取消"
                        aria-label="取消重命名"
                        onMouseDown={(event) => {
                          event.preventDefault();
                          handleWorkspaceRenameCancel();
                        }}
                      >
                        <CloseOutlined style={{ fontSize: 12 }} />
                      </HistoryActionButton>
                    </HistoryEditRow>
                  ) : (
                    <HistoryBucketButton
                      onClick={() => toggleWorkspaceGroup(workspacePath)}
                      aria-expanded={!collapsed}
                      title={workspacePath}
                    >
                      <HistoryBucketIcon $expanded={!collapsed}>
                        <RightOutlined style={{ fontSize: 10 }} />
                      </HistoryBucketIcon>
                      <span
                        style={{
                          flex: 1,
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {workspaceGroup.label}
                      </span>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 500,
                          color: 'hsl(var(--muted-foreground) / 0.6)',
                          marginLeft: 'auto',
                          flexShrink: 0,
                        }}
                      >
                        {workspaceGroup.sessions.length}
                      </span>
                      {!isDefaultWorkspacePath(workspacePath) && (
                        <HistoryActionButton
                          title="重命名工作区"
                          aria-label={`重命名工作区 ${workspaceGroup.label}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleStartWorkspaceRename(
                              workspacePath,
                              workspaceGroup.label,
                            );
                          }}
                          style={{
                            position: 'static',
                            opacity: 1,
                            pointerEvents: 'auto',
                          }}
                        >
                          <EditOutlined style={{ fontSize: 10 }} />
                        </HistoryActionButton>
                      )}
                    </HistoryBucketButton>
                  )}
                  {!collapsed && (
                    <HistoryList>
                      {visibleSessions.map(
                        ({ session: s, activityMs: _activityMs }) => {
                          const agentId = getAgentIdFromSessionKey(s.key);
                          const agentName = agentNameById[agentId] || agentId;
                          const channelName = getSessionChannelName(s);
                          const sessionLabel = getHistorySessionLabel(
                            s,
                            sessionLabels,
                          );
                          const editing = editingSessionKey === s.key;
                          const active =
                            activeTab === 'chat' && currentSessionKey === s.key;

                          return (
                            <HistoryItemRow key={s.key}>
                              {editing ? (
                                <HistoryEditRow>
                                  <HistoryEditInput
                                    autoFocus
                                    aria-label="会话名称"
                                    value={editingLabel}
                                    onChange={(event) =>
                                      setEditingLabel(event.target.value)
                                    }
                                    onKeyDown={handleRenameKeyDown}
                                    onBlur={() => void handleSubmitRename()}
                                    maxLength={50}
                                  />
                                  <HistoryActionButton
                                    title="保存"
                                    aria-label="保存会话名称"
                                    onMouseDown={(event) => {
                                      event.preventDefault();
                                      void handleSubmitRename();
                                    }}
                                  >
                                    <CheckOutlined style={{ fontSize: 12 }} />
                                  </HistoryActionButton>
                                  <HistoryActionButton
                                    title="取消"
                                    aria-label="取消重命名"
                                    onMouseDown={(event) => {
                                      event.preventDefault();
                                      handleCancelRename();
                                    }}
                                  >
                                    <CloseOutlined style={{ fontSize: 12 }} />
                                  </HistoryActionButton>
                                </HistoryEditRow>
                              ) : (
                                <>
                                  <HistoryItemButton
                                    $active={active}
                                    onClick={() =>
                                      handleSwitchHistorySession(s.key)
                                    }
                                    onDoubleClick={() => handleStartRename(s)}
                                    aria-current={active ? 'page' : undefined}
                                  >
                                    <HistoryItemMeta>
                                      <HistoryAgentBadge>
                                        {agentName}
                                      </HistoryAgentBadge>
                                      {channelName && (
                                        <HistoryChannelBadge
                                          title={channelName}
                                        >
                                          {channelName}
                                        </HistoryChannelBadge>
                                      )}
                                      <HistoryItemTitle>
                                        {sessionLabel}
                                      </HistoryItemTitle>
                                    </HistoryItemMeta>
                                    {s.lastMessagePreview && (
                                      <HistoryItemPreview>
                                        {s.lastMessagePreview}
                                      </HistoryItemPreview>
                                    )}
                                  </HistoryItemButton>
                                  <HistoryItemActions>
                                    <HistoryActionButton
                                      title="重命名"
                                      aria-label={`重命名 ${sessionLabel}`}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handleStartRename(s);
                                      }}
                                    >
                                      <EditOutlined style={{ fontSize: 12 }} />
                                    </HistoryActionButton>
                                    <HistoryActionButton
                                      title="删除"
                                      aria-label={`删除 ${sessionLabel}`}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handleDeleteHistorySession(
                                          s,
                                          sessionLabel,
                                        );
                                      }}
                                    >
                                      <DeleteOutlined
                                        style={{ fontSize: 12 }}
                                      />
                                    </HistoryActionButton>
                                  </HistoryItemActions>
                                </>
                              )}
                            </HistoryItemRow>
                          );
                        },
                      )}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            loadMoreWorkspaceSessions(workspacePath)
                          }
                          style={{
                            marginLeft: '0.5rem',
                            padding: '0.25rem 0.5rem',
                            borderRadius: '0.375rem',
                            border: 'none',
                            background: 'transparent',
                            color: 'hsl(var(--muted-foreground))',
                            fontSize: '11px',
                            fontWeight: 500,
                            cursor: 'pointer',
                            transition:
                              'color var(--duration-normal) var(--ease-out)',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.color =
                              'hsl(var(--foreground))';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.color =
                              'hsl(var(--muted-foreground))';
                          }}
                        >
                          显示更多 ({loadMoreCount})
                        </button>
                      )}
                    </HistoryList>
                  )}
                </HistoryBucket>
              );
            })
          )}
        </HistorySection>
      )}
    </SidebarContainer>
  );
}
