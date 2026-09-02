// info AgentChatContent — Agent 聊天内容组件（单会话模式）
// info 使用 V2ChatContentChat 独立模式渲染消息区与输入栏
// info 通过 IpcChatTransport（POST AIStreamOpen + IPC 流事件）接收助手流式回复与工具审批请求

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { ArrowLeftOutlined, MessageOutlined } from '@ant-design/icons';
import { Button, Spin } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { ChatShell } from '../../../../../components/ai/shared/ChatShell/ChatShell';
import { V2ChatContentChat } from '../../../../../components/ai/shared/V2ChatContent/V2ChatContentChat';
import type { AiChatPanelConfig } from '../../../../../components/ai/shared/AiChatPanel/types';
import { AiSharedThemeProvider } from '../../../../../components/ai/shared/providers/AiSharedThemeProvider';
import { XProviderWrapper } from '../../../../../components/ai/shared/providers/XProviderWrapper';
import {
  useAgentSessionPrewarm,
  useAgentSessionResolve,
} from '../../../../../apis/aiRuntime/agentSession';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { getServePort } from '../../../../../../setupAxios';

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

// info 标题图标
const TitleIcon = styled(MessageOutlined)`
  font-size: 16px;
`;

// info 返回按钮
const BackButton = styled(Button)`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Medium};
`;

// info 中心内容区
const CenterWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
`;

// info 会话初始化加载态
const LoadingWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 会话初始化失败态
const ErrorWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
`;

// info AgentChatContent Props
interface AgentChatContentProps {
  // info Agent ID
  agentId: string;
  // info Agent 名称
  agentName: string;
  // info Agent 类型（默认 claudeCode，与主进程 AgentChatContextProvider 默认一致）
  agentType?: string;
  // info 返回回调（可选，用于从管理页面导航回来）
  onBack?: () => void;
}

/**
 * AgentChatContent — Agent 聊天内容组件
 */
export const AgentChatContent: React.FC<AgentChatContentProps> = ({
  agentId,
  agentName,
  agentType = 'claudeCode',
  onBack,
}) => {
  // info 会话 ID（由 resolve 按 agentId 生成确定性会话，单会话模式）
  const [sessionId, setSessionId] = useState<string | null>(null);
  // info 会话初始化是否失败（失败时展示重试入口）
  const [initFailed, setInitFailed] = useState(false);
  // info 是否已执行过初始化（防止 effect 因 fetch 引用变化重复触发）
  const initialized = useRef(false);

  // info AgentSession API hooks（resolve 获取会话 ID + prewarm 预热连接）
  const [, prewarmFetch] = useAgentSessionPrewarm();
  const [, resolveFetch] = useAgentSessionResolve();

  // info 初始化会话：resolve 获取确定性 sessionId 并预热连接
  const initSession = useCallback(async () => {
    setInitFailed(false);
    try {
      const resolveRes = await resolveFetch({ data: { agentId } });
      const resolvedSessionId = resolveRes?.data?.data?.sessionId ?? '';
      if (!resolvedSessionId) {
        setInitFailed(true);
        return;
      }
      setSessionId(resolvedSessionId);
      await prewarmFetch({ data: { sessionId: resolvedSessionId } });
    } catch {
      // info resolve/prewarm 失败时展示重试入口
      setInitFailed(true);
    }
  }, [agentId, resolveFetch, prewarmFetch]);

  // info 挂载时初始化一次会话连接
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void initSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  // info V2ChatContentChat 配置（复用 AiChatPanelConfig，Agent 场景无模型菜单与附件能力）
  const chatConfig = useMemo<AiChatPanelConfig>(
    () => ({
      title: agentName,
      contentRenderer: (content: string) => content,
      placeholder: {
        welcomeTitle: `与 ${agentName} 对话`,
        welcomeDescription: '输入消息开始对话，工具调用会弹出审批卡片',
        promptGroups: [],
        extractPromptText: (info) =>
          info.data?.description as string | undefined,
      },
      onRegenerate: () => {},
      sender: {
        modelMenuItems: [],
        selectedModelId: '',
        onModelChange: () => {},
        isVisionModel: false,
      },
    }),
    [agentName],
  );

  // info 发送消息扩展体：Agent Session 参数（IpcChatTransport 据此构造 agent-session:<sessionId> 主题）
  const sendExtraBody = useMemo<Record<string, unknown>>(
    () => ({
      agentSessionParams: {
        agentId,
        agentType,
        sessionId: sessionId ?? '',
      },
    }),
    [agentId, agentType, sessionId],
  );

  // info 历史加载端点：agent-session 线性链读取（sessions/get 前缀分流，useTopicMessages 固定 POST topicId）
  const messagesEndpoint = useMemo<string | null>(() => {
    if (!sessionId) return null;
    return `http://localhost:${getServePort()}/api${NodeIPCServerUrl.EdgeAISessionsGet}`;
  }, [sessionId]);

  // info 历史加载主题：agent-session:<sessionId>（与 IpcChatTransport 写入侧同一前缀约定）
  const historyTopic = useMemo<string | null>(() => {
    if (!sessionId) return null;
    return `agent-session:${sessionId}`;
  }, [sessionId]);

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
          <TitleIcon />
          {agentName}
        </AgentTitle>
      </Navbar>

      {/* 会话初始化失败态（提供重试入口） */}
      {initFailed ? (
        <ErrorWrapper>
          <span>会话初始化失败，请重试</span>
          <Button type="primary" onClick={() => void initSession()}>
            重试
          </Button>
        </ErrorWrapper>
      ) : sessionId ? (
        // info 会话就绪：V2ChatContentChat 独立模式渲染消息区与输入栏
        // info 历史加载：agent-session 线性链经 sessions/get 分流返回（重启后完整回显）
        <V2ChatContentChat
          chatId={sessionId}
          config={chatConfig}
          sendExtraBody={sendExtraBody}
          topicId={historyTopic ?? undefined}
          messagesEndpoint={messagesEndpoint}
        />
      ) : (
        // info 会话解析中：展示加载态
        <LoadingWrapper>
          <Spin />
        </LoadingWrapper>
      )}
    </CenterWrapper>
  );

  return (
    <Wrapper>
      <AiSharedThemeProvider>
        <XProviderWrapper>
          <ChatShell
            center={center}
            storageKeyPrefix={`AGENT_CHAT_${agentId}`}
          />
        </XProviderWrapper>
      </AiSharedThemeProvider>
    </Wrapper>
  );
};

export default AgentChatContent;
