/**
 * Sidebar 组件
 * OpenClaw 模块的导航侧边栏
 * 使用 styled-components 和 antd Design Token
 */
import { useMemo, useCallback, useRef, useState, useEffect } from 'react';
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
import {
  getSessionActivityMs,
  getSessionBucket,
  type SessionBucketKey,
} from './session-buckets';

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

/* 分桶展开默认值 */
const DEFAULT_EXPANDED_SESSION_BUCKETS: Record<SessionBucketKey, boolean> = {
  today: true,
  withinWeek: true,
  withinMonth: false,
  older: false,
};

/* 会话分桶文案 */
const SESSION_BUCKET_LABELS: Record<SessionBucketKey, string> = {
  today: '今天',
  withinWeek: '一周内',
  withinMonth: '一月内',
  older: '更早',
};

/* 从会话 key 获取 Agent ID */
function getAgentIdFromSessionKey(sessionKey: string): string {
  if (!sessionKey.startsWith('agent:')) return 'main';
  const [, agentId] = sessionKey.split(':');
  return agentId || 'main';
}

/* 获取会话的频道显示名（排除 webchat 桌面端默认频道） */
function getSessionChannelName(session: ChatSession): string | null {
  if (!session.channel || session.channel === 'webchat') return null;
  return CHANNEL_NAMES[session.channel as keyof typeof CHANNEL_NAMES] ?? session.channel;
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

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [expandedSessionBuckets, setExpandedSessionBuckets] = useState<
    Record<SessionBucketKey, boolean>
  >(() => ({ ...DEFAULT_EXPANDED_SESSION_BUCKETS }));
  const [editingSessionKey, setEditingSessionKey] = useState<string | null>(
    null,
  );
  const [editingLabel, setEditingLabel] = useState('');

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

  /* 定时刷新历史分桶 */
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  /* Agent 名称映射 */
  const agentNameById = useMemo(
    () =>
      Object.fromEntries((agents ?? []).map((agent) => [agent.id, agent.name])),
    [agents],
  );

  /* 会话历史分桶 */
  const sessionBuckets = useMemo(() => {
    const buckets: Array<{
      key: SessionBucketKey;
      label: string;
      sessions: ChatSession[];
    }> = [
      { key: 'today', label: SESSION_BUCKET_LABELS.today, sessions: [] },
      {
        key: 'withinWeek',
        label: SESSION_BUCKET_LABELS.withinWeek,
        sessions: [],
      },
      {
        key: 'withinMonth',
        label: SESSION_BUCKET_LABELS.withinMonth,
        sessions: [],
      },
      { key: 'older', label: SESSION_BUCKET_LABELS.older, sessions: [] },
    ];
    const bucketMap = Object.fromEntries(
      buckets.map((bucket) => [bucket.key, bucket]),
    ) as Record<SessionBucketKey, (typeof buckets)[number]>;

    sessions
      .map((session) => ({
        session,
        activityMs: getSessionActivityMs(session, sessionLastActivity),
      }))
      .sort((a, b) => b.activityMs - a.activityMs)
      .forEach(({ session, activityMs }) => {
        bucketMap[getSessionBucket(activityMs, nowMs)].sessions.push(session);
      });

    return buckets;
  }, [nowMs, sessionLastActivity, sessions]);

  /* 切换历史分桶展开状态 */
  const handleToggleSessionBucket = useCallback(
    (bucketKey: SessionBucketKey) => {
      setExpandedSessionBuckets((current) => ({
        ...current,
        [bucketKey]: !current[bucketKey],
      }));
    },
    [],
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
          {sessions.length === 0 ? (
            <HistoryEmptyText>暂无历史对话</HistoryEmptyText>
          ) : (
            sessionBuckets.map((bucket) => {
              const expanded = expandedSessionBuckets[bucket.key] ?? false;
              if (bucket.sessions.length === 0) return null;

              return (
                <HistoryBucket key={bucket.key}>
                  <HistoryBucketButton
                    onClick={() => handleToggleSessionBucket(bucket.key)}
                    aria-expanded={expanded}
                  >
                    <HistoryBucketIcon $expanded={expanded}>
                      <RightOutlined style={{ fontSize: 10 }} />
                    </HistoryBucketIcon>
                    <span>{bucket.label}</span>
                  </HistoryBucketButton>
                  {expanded && (
                    <HistoryList>
                      {bucket.sessions.map((session) => {
                        const agentId = getAgentIdFromSessionKey(session.key);
                        const agentName = agentNameById[agentId] || agentId;
                        const channelName = getSessionChannelName(session);
                        const sessionLabel = getHistorySessionLabel(
                          session,
                          sessionLabels,
                        );
                        const editing = editingSessionKey === session.key;
                        const active =
                          activeTab === 'chat' &&
                          currentSessionKey === session.key;

                        return (
                          <HistoryItemRow key={session.key}>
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
                                    handleSwitchHistorySession(session.key)
                                  }
                                  onDoubleClick={() =>
                                    handleStartRename(session)
                                  }
                                  aria-current={active ? 'page' : undefined}
                                >
                                  <HistoryItemMeta>
                                    <HistoryAgentBadge>
                                      {agentName}
                                    </HistoryAgentBadge>
                                    {channelName && (
                                      <HistoryChannelBadge title={channelName}>
                                        {channelName}
                                      </HistoryChannelBadge>
                                    )}
                                    <HistoryItemTitle>
                                      {sessionLabel}
                                    </HistoryItemTitle>
                                  </HistoryItemMeta>
                                  {session.lastMessagePreview && (
                                    <HistoryItemPreview>
                                      {session.lastMessagePreview}
                                    </HistoryItemPreview>
                                  )}
                                </HistoryItemButton>
                                <HistoryItemActions>
                                  <HistoryActionButton
                                    title="重命名"
                                    aria-label={`重命名 ${sessionLabel}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handleStartRename(session);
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
                                        session,
                                        sessionLabel,
                                      );
                                    }}
                                  >
                                    <DeleteOutlined style={{ fontSize: 12 }} />
                                  </HistoryActionButton>
                                </HistoryItemActions>
                              </>
                            )}
                          </HistoryItemRow>
                        );
                      })}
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
