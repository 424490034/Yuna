/**
 * AgentChatContent — Agent 聊天内容组件
 * 使用 ChatShell 三栏布局 + Inputbar 输入栏
 * 基准参照: cherry-studio AgentChat.tsx
 * 会话管理: 对接 AI 通用会话 API (featureType: 'agent')
 */
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { PlusOutlined, DeleteOutlined, MessageOutlined, ArrowLeftOutlined, LoadingOutlined } from '@ant-design/icons';
import { Button, Empty, Spin, Popconfirm } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { ChatShell } from '../../../../../components/ai/shared/ChatShell/ChatShell';
import { Inputbar } from '../../../../../components/ai/shared/Messages/Inputbar/Inputbar';
import type { SendMessagePayload } from '../../../../../components/ai/shared/Messages/Inputbar/types';
import {
  useAISessions,
  useAICreateSession,
  useAISession,
  useAIClearSession,
} from '../../../../../apis/ai/sessions';

// info Agent 会话的 featureType
const AGENT_FEATURE_TYPE = 'agent';

// info 会话数据类型
interface AgentSession {
  // info 会话唯一标识
  id: string;
  // info 会话名称
  name: string;
  // info 最后更新时间
  updatedAt: number;
  // info 消息数量
  messageCount: number;
}

// info 消息数据类型
interface ChatMessage {
  // info 消息唯一标识
  id: string;
  // info 角色: user / assistant
  role: 'user' | 'assistant';
  // info 消息内容
  content: string;
  // info 时间戳
  timestamp: number;
}

// info 主容器
const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
`;

// info 导航栏
const Navbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 0.5px solid var(--border-color, #e5e7eb);
  flex-shrink: 0;
  min-height: 48px;
  background: var(--card);
`;

// info Agent 名称标题
const AgentTitle = styled.h2`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 返回按钮
const BackButton = styled.button`
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-secondary, rgba(0, 0, 0, 0.45));
  padding: 4px 8px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Small};
  transition: all 0.15s ease;

  &:hover {
    color: var(--text-primary);
    background: var(--hover-bg, rgba(0, 0, 0, 0.04));
  }
`;

// info 会话列表容器
const SessionListWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
`;

// info 会话列表头部
const SessionListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 0.5px solid var(--border-color, #e5e7eb);
  flex-shrink: 0;
`;

// info 会话列表标题
const SessionListTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
`;

// info 会话列表
const SessionList = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 8px;
`;

// info 会话项
const SessionItem = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 8px;
  cursor: pointer;
  margin-bottom: 4px;
  background: ${({ $active }) => ($active ? 'var(--primary-light, rgba(22, 119, 255, 0.08))' : 'transparent')};
  color: ${({ $active }) => ($active ? 'var(--primary, #1677ff)' : Color.TextColor)};
  transition: background 0.15s ease;

  &:hover {
    background: ${({ $active }) =>
      $active ? 'var(--primary-light, rgba(22, 119, 255, 0.12))' : 'var(--hover-bg, rgba(0, 0, 0, 0.04))'};
  }
`;

// info 会话项名称
const SessionName = styled.span`
  font-size: ${FontSize.Small};
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 会话项删除按钮
const SessionDeleteBtn = styled.button`
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-secondary, rgba(0, 0, 0, 0.45));
  padding: 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.15s ease;

  ${SessionItem}:hover & {
    opacity: 1;
  }

  &:hover {
    color: var(--error, #ff4d4f);
    background: var(--error-light, rgba(255, 77, 79, 0.08));
  }
`;

// info 消息列表容器
const MessageListWrapper = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 消息气泡
const MessageBubble = styled.div<{ $role: 'user' | 'assistant' }>`
  max-width: 80%;
  padding: 12px 16px;
  border-radius: 12px;
  font-size: ${FontSize.Medium};
  line-height: 1.5;
  word-break: break-word;
  align-self: ${({ $role }) => ($role === 'user' ? 'flex-end' : 'flex-start')};
  background: ${({ $role }) =>
    $role === 'user' ? 'var(--primary, #1677ff)' : 'var(--card, #ffffff)'};
  color: ${({ $role }) =>
    $role === 'user' ? '#ffffff' : Color.TextColor};
  border: ${({ $role }) =>
    $role === 'assistant' ? '0.5px solid var(--border-color, #e5e7eb)' : 'none'};
`;

// info 空状态容器
const EmptyStateWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px;
`;

// info 中心内容区
const CenterWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
`;

// info 加载状态容器
const LoadingWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info AgentChatContent Props
interface AgentChatContentProps {
  // info Agent ID
  agentId: string;
  // info Agent 名称
  agentName: string;
  // info 返回回调（可选，用于从管理页面导航回来）
  onBack?: () => void;
}

/**
 * AgentChatContent — Agent 聊天内容组件
 */
export const AgentChatContent: React.FC<AgentChatContentProps> = ({
  agentId,
  agentName,
  onBack,
}) => {
  // info 会话列表（本地状态）
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  // info 当前活跃会话 ID
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  // info 消息列表
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // info 是否正在生成
  const [isGenerating, setIsGenerating] = useState(false);
  // info 是否正在加载会话列表
  const [isSessionsLoading, setIsSessionsLoading] = useState(false);
  // info 是否已初始化
  const initialized = useRef(false);

  // info AI 会话 API hooks
  const [, fetchSessions] = useAISessions(AGENT_FEATURE_TYPE);
  const { createSession } = useAICreateSession();
  const { getSession } = useAISession();
  const { clearSession } = useAIClearSession();

  // info 加载会话列表
  const loadSessions = useCallback(async () => {
    setIsSessionsLoading(true);
    try {
      const res = await fetchSessions({ data: { featureType: AGENT_FEATURE_TYPE } });
      const apiSessions = res?.data?.data?.sessions ?? [];
      const mapped: AgentSession[] = apiSessions.map((s) => ({
        id: s.id,
        name: s.title || '未命名对话',
        updatedAt: s.lastActiveAt,
        messageCount: s.messageCount ?? 0,
      }));
      setSessions(mapped);
    } catch {
      // info 保持已有数据
    } finally {
      setIsSessionsLoading(false);
    }
  }, [fetchSessions]);

  // info 初始化加载会话列表
  useEffect(() => {
    if (!initialized.current) {
      initialized.current = true;
      loadSessions();
    }
  }, [loadSessions]);

  // info 当前活跃会话
  const _activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  // info 新建会话
  const handleNewSession = useCallback(async () => {
    try {
      const res = await createSession(AGENT_FEATURE_TYPE, `新对话 ${sessions.length + 1}`);
      const newSessionData = res?.data?.data?.session;
      if (newSessionData) {
        const newSession: AgentSession = {
          id: newSessionData.id,
          name: newSessionData.title || '新对话',
          updatedAt: Date.now(),
          messageCount: 0,
        };
        setSessions((prev) => [newSession, ...prev]);
        setActiveSessionId(newSession.id);
        setMessages([]);
      }
    } catch {
      // info 降级：使用本地 ID
      const newSession: AgentSession = {
        id: `session-local-${Date.now()}`,
        name: `新对话 ${sessions.length + 1}`,
        updatedAt: Date.now(),
        messageCount: 0,
      };
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
      setMessages([]);
    }
  }, [sessions.length, createSession]);

  // info 切换会话（加载消息历史）
  const handleSwitchSession = useCallback(
    async (sessionId: string) => {
      setActiveSessionId(sessionId);
      setMessages([]);
      // info 尝试从 API 加载消息历史
      try {
        const res = await getSession(AGENT_FEATURE_TYPE, sessionId);
        const apiMessages = res?.data?.data?.messages;
        if (apiMessages && apiMessages.length > 0) {
          const mapped: ChatMessage[] = apiMessages.map((m, i) => ({
            id: `msg-${sessionId}-${i}`,
            role: m.role as 'user' | 'assistant',
            content: m.content ?? '',
            timestamp: Date.now(),
          }));
          setMessages(mapped);
        }
      } catch {
        // info 保持空消息列表
      }
    },
    [getSession],
  );

  // info 删除会话
  const handleDeleteSession = useCallback(
    async (sessionId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      try {
        await clearSession(AGENT_FEATURE_TYPE, sessionId);
      } catch {
        // info 忽略 API 错误，继续删除本地状态
      }
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
    },
    [activeSessionId, clearSession],
  );

  // info 发送消息
  const handleSubmit = useCallback(
    (payload: SendMessagePayload) => {
      if (!payload.text.trim()) return;

      // info 如果没有活跃会话，自动创建
      let currentSessionId = activeSessionId;
      if (!currentSessionId) {
        const newSession: AgentSession = {
          id: `session-local-${Date.now()}`,
          name: payload.text.slice(0, 30),
          updatedAt: Date.now(),
          messageCount: 0,
        };
        setSessions((prev) => [newSession, ...prev]);
        currentSessionId = newSession.id;
        setActiveSessionId(currentSessionId);
      }

      // info 添加用户消息
      const userMessage: ChatMessage = {
        id: `msg-${Date.now()}`,
        role: 'user',
        content: payload.text,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage]);

      // info 模拟助手回复（后续对接真实 streaming API）
      setIsGenerating(true);
      setTimeout(() => {
        const assistantMessage: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: 'assistant',
          content: `收到你的消息: "${payload.text}"。这是来自 ${agentName} 的回复。`,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
        setIsGenerating(false);

        // info 更新会话消息数
        setSessions((prev) =>
          prev.map((s) =>
            s.id === currentSessionId
              ? { ...s, messageCount: s.messageCount + 2, updatedAt: Date.now() }
              : s,
          ),
        );
      }, 1000);
    },
    [activeSessionId, agentName],
  );

  // info 会话列表侧边栏
  const sidebar = (
    <SessionListWrapper>
      <SessionListHeader>
        <SessionListTitle>会话</SessionListTitle>
        <Button
          data-testid="new-session-btn"
          type="text"
          size="small"
          icon={<PlusOutlined />}
          onClick={handleNewSession}
          loading={isSessionsLoading}
        />
      </SessionListHeader>
      {isSessionsLoading ? (
        <LoadingWrapper>
          <Spin indicator={<LoadingOutlined spin />} />
        </LoadingWrapper>
      ) : (
        <SessionList>
          {sessions.map((session) => (
            <SessionItem
              key={session.id}
              $active={session.id === activeSessionId}
              onClick={() => handleSwitchSession(session.id)}
            >
              <MessageOutlined style={{ marginRight: 8, fontSize: 14 }} />
              <SessionName>{session.name || '未命名对话'}</SessionName>
              <Popconfirm
                title="确定删除此会话？"
                onConfirm={(e) => {
                  handleDeleteSession(session.id, e as unknown as React.MouseEvent);
                }}
                okText="删除"
                cancelText="取消"
              >
                <SessionDeleteBtn
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                  title="删除会话"
                >
                  <DeleteOutlined style={{ fontSize: 12 }} />
                </SessionDeleteBtn>
              </Popconfirm>
            </SessionItem>
          ))}
          {sessions.length === 0 && !isSessionsLoading && (
            <Empty
              description="暂无会话"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              style={{ marginTop: 40 }}
            />
          )}
        </SessionList>
      )}
    </SessionListWrapper>
  );

  // info 中心内容区
  const center = (
    <CenterWrapper>
      {/* 导航栏 */}
      <Navbar>
        <AgentTitle>
          {onBack && (
            <BackButton onClick={onBack} data-testid="back-btn">
              <ArrowLeftOutlined />
              返回
            </BackButton>
          )}
          <MessageOutlined style={{ fontSize: 16 }} />
          {agentName}
        </AgentTitle>
      </Navbar>

      {/* 消息列表或空状态 */}
      {messages.length > 0 ? (
        <MessageListWrapper>
          {messages.map((msg) => (
            <MessageBubble key={msg.id} $role={msg.role}>
              {msg.content}
            </MessageBubble>
          ))}
        </MessageListWrapper>
      ) : (
        <EmptyStateWrapper>
          <Empty
            description="开始对话"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          >
            <Button
              type="primary"
              onClick={handleNewSession}
            >
              新建会话
            </Button>
          </Empty>
        </EmptyStateWrapper>
      )}

      {/* 输入栏 */}
      <Inputbar
        topicId={`agent-${agentId}`}
        onSubmit={handleSubmit}
        onStop={() => setIsGenerating(false)}
        isGenerating={isGenerating}
        disabled={false}
        placeholder={`向 ${agentName} 发送消息...`}
      />
    </CenterWrapper>
  );

  return (
    <Wrapper>
      <ChatShell
        sidebar={sidebar}
        center={center}
        storageKeyPrefix={`AGENT_CHAT_${agentId}`}
      />
    </Wrapper>
  );
};

export default AgentChatContent;