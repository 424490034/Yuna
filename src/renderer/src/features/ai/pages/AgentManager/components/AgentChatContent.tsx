/**
 * AgentChatContent — Agent 聊天内容组件（单会话模式）
 * 使用 ChatShell 布局 + AgentComposer 输入栏
 * 会话管理复用 useAgentSessionSync（AgentSession 运行时，按 agent 维度单会话）
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { ArrowLeftOutlined, MessageOutlined } from '@ant-design/icons';
import { Button, Empty } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { ChatShell } from '../../../../../components/ai/shared/ChatShell/ChatShell';
import { useAgentSessionSync } from '../../../../../components/ai/shared/sync/useAgentSessionSync';
import {
  useAgentSessionPrewarm,
  useAgentSessionCloseWarm,
  useAgentSessionBeginTurn,
  useAgentSessionSendMessage,
  useAgentSessionCloseSession,
  useAgentSessionResolve,
} from '../../../../../apis/aiRuntime/agentSession';
import AgentComposer, {
  type AgentComposerSendOptions,
} from '../../../../../components/ai/shared/Messages/Inputbar/composer/variants/AgentComposer';
import { QuickPanelProvider } from '../../../../../components/ai/shared/Messages/Inputbar/composer/quickPanel/QuickPanelProvider';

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
const BackButton = styled(Button)`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Medium};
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
  // info 消息列表
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // info 是否正在生成
  const [isGenerating, setIsGenerating] = useState(false);
  // info 会话 ID（单会话，由 prewarm 建立）
  const [sessionId, setSessionId] = useState<string | null>(null);
  // info 是否已初始化
  const initialized = useRef(false);

  // info AgentSession API hooks（迁移自 sync，useRequest + NodeIPCServerUrl）
  const [, prewarmFetch] = useAgentSessionPrewarm();
  const [, closeWarmFetch] = useAgentSessionCloseWarm();
  const [, beginTurnFetch] = useAgentSessionBeginTurn();
  const [, sendMessageFetch] = useAgentSessionSendMessage();
  const [, closeSessionFetch] = useAgentSessionCloseSession();
  const [, resolveFetch] = useAgentSessionResolve();

  // info 构造 useAgentSessionSync 的 API 操作集合（数据源为 apis/aiRuntime/agentSession）
  const sessionSyncApi = useMemo(
    () => ({
      prewarmAgentSession: async (agentIdInput: string, _topicId: string) => {
        // info 先 resolve 获取确定性 sessionId，再预热连接（后端契约：prewarm 需 sessionId）
        const resolveRes = await resolveFetch({ data: { agentId: agentIdInput } });
        const resolvedSessionId = resolveRes?.data?.data?.sessionId ?? '';
        if (!resolvedSessionId) return { data: { sessionId: '' } };
        await prewarmFetch({ data: { sessionId: resolvedSessionId } });
        return { data: { sessionId: resolvedSessionId } };
      },
      closeAgentSessionWarm: async (sessionIdInput: string) => {
        await closeWarmFetch({ data: { sessionId: sessionIdInput } });
        return { data: { ok: true } };
      },
      beginAgentSessionTurn: async (sessionIdInput: string) => {
        const res = await beginTurnFetch({ data: { sessionId: sessionIdInput } });
        return { data: res?.data?.data ?? { turnId: '' } };
      },
      sendAgentSessionMessage: async (data: { sessionId: string; message: string; attachments?: Array<{ type: string; url: string; name: string }> }) => {
        const res = await sendMessageFetch({ data });
        return { data: res?.data?.data ?? { messageId: '', sessionId: data.sessionId, status: '' } };
      },
      closeAgentSession: async (sessionIdInput: string) => {
        await closeSessionFetch({ data: { sessionId: sessionIdInput } });
        return { data: { ok: true } };
      },
    }),
    [prewarmFetch, closeWarmFetch, beginTurnFetch, sendMessageFetch, closeSessionFetch, resolveFetch],
  );

  // info 会话同步（复用 shared 单会话模式）
  const sessionSync = useAgentSessionSync(sessionSyncApi);

  // info 初始化：prewarm 建立会话连接
  useEffect(() => {
    if (!initialized.current) {
      initialized.current = true;
      const init = async () => {
        try {
          const topicId = `agent-${agentId}`;
          await sessionSync.prewarm(agentId, topicId);
          if (sessionSync.session.sessionId) {
            setSessionId(sessionSync.session.sessionId);
          }
        } catch {
          // info prewarm 失败静默降级，发送时再尝试
        }
      };
      void init();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  // info 停止生成
  const handleStop = useCallback(async () => {
    setIsGenerating(false);
    if (sessionId) {
      try {
        await sessionSync.closeWarm();
      } catch {
        // info 停止失败静默降级
      }
    }
  }, [sessionId, sessionSync]);

  // info 发送消息（适配 AgentComposer sendMessage 契约 → AgentSessionSendMessageRequest）
  const handleSend = useCallback(
    async (
      message?: { text: string },
      options?: AgentComposerSendOptions,
    ) => {
      const text = message?.text ?? '';
      if (!text.trim()) return;

      // info 添加用户消息（乐观，不依赖会话连接）
      const userMessage: ChatMessage = {
        id: `msg-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage]);

      // info 无会话时先建立连接
      let currentSessionId = sessionId;
      if (!currentSessionId) {
        try {
          const topicId = `agent-${agentId}`;
          await sessionSync.prewarm(agentId, topicId);
          currentSessionId = sessionSync.session.sessionId ?? null;
          if (currentSessionId) setSessionId(currentSessionId);
        } catch {
          currentSessionId = null;
        }
      }
      if (!currentSessionId) {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: 'assistant',
            content: '会话连接失败，请重试。',
            timestamp: Date.now(),
          },
        ]);
        return;
      }

      // info 开始对话轮次（对齐运行时时序：prewarm → beginTurn → enqueueUserMessage）
      try {
        await sessionSync.beginTurn();
      } catch {
        // info beginTurn 失败静默降级，仍尝试发送
      }

      // info 提取附件并真实发送
      setIsGenerating(true);
      try {
        const attachments = ((options?.body?.userMessageParts ?? []) as Array<{ type?: string; url?: string; filename?: string }>)
          .filter((p) => p?.type === 'file' || p?.type === 'image')
          .map((p) => ({
            type: 'file',
            url: p?.url ?? '',
            name: p?.filename ?? '',
          }));
        // info 提取技能白名单（由 AgentComposer 从选中 skill token 生成）
        const skills = options?.body?.skills ?? undefined;
        // info 提取参考项目路径(cwd,由 $ workspace token 生成,限制运行时执行范围)
        const cwd = options?.body?.cwd ?? undefined;
        await sessionSync.sendMessage({
          sessionId: currentSessionId,
          message: text,
          ...(attachments.length > 0 ? { attachments } : {}),
          ...(skills && skills.length > 0 ? { skills } : {}),
          ...(cwd ? { cwd } : {}),
        });
      } catch {
        // info 发送失败提示用户
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: 'assistant',
            content: '消息发送失败，请重试。',
            timestamp: Date.now(),
          },
        ]);
      } finally {
        setIsGenerating(false);
      }
    },
    [agentId, sessionId, sessionSync],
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
          />
        </EmptyStateWrapper>
      )}

      {/* 输入栏（AgentComposer 替换废弃 Inputbar） */}
      <QuickPanelProvider>
        <AgentComposer
          agentId={agentId}
          sessionId={sessionId ?? `agent-${agentId}`}
          sendMessage={handleSend}
          stop={handleStop}
          isStreaming={isGenerating}
          canChangeAgent={false}
          compactWhenSingleLine
        />
      </QuickPanelProvider>
    </CenterWrapper>
  );

  return (
    <Wrapper>
      <ChatShell
        center={center}
        storageKeyPrefix={`AGENT_CHAT_${agentId}`}
      />
    </Wrapper>
  );
};

export default AgentChatContent;
