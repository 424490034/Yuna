// info AgentChatContent — AgentManager 聊天视图，装配 yuna AgentChatPanel
// info 每个 Agent 固定一个确定性会话：resolve(agentId) → sessionId → agent-session:<id>
// info 消息经独立 Chat 实例（IpcChatTransport）流式接收，历史经 sessions/get 线性链回填
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Spin } from 'antd';
import {
  AgentChatPanel,
  AppShellProviders,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../yunaScope/YunaI18nProvider';
import { useYunaPanelProps } from '../../../yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../yunaPanel/useYunaShellProviders';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { Theme } from '../../../../../consts/theme';
import { useAgentSessionInit } from '../hooks/useAgentSessionInit';
import { useAgentChatSource } from '../hooks/useAgentChatSource';
import { AgentChatHeader } from './AgentChatHeader';

// info 面板根容器：撑满页面并让 yuna 作用域参与纵向布局
const PanelFrame = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  overflow: hidden;

  > .yuna-scope {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
`;

// info 面板主体：让 AgentChatPanel 撑满可用高度
const PanelSurface = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
`;

// info 历史加载提示条
const HistoryLoadingBar = styled.div`
  padding: 8px 16px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 对话错误提示条（含重试动作）
const ErrorBar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 8px 16px;
  padding: 8px 12px;
  border-radius: 8px;
  background: ${Color.BackgroundRed};
  color: ${Color.Error};
  font-size: ${FontSize.Small};
`;

// info 错误文案
const ErrorText = styled.span`
  flex: 1;
  min-width: 0;
  word-break: break-word;
`;

// info 会话解析加载态
const LoadingWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 会话解析失败态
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
export interface AgentChatContentProps {
  // info Agent ID
  agentId: string;
  // info Agent 名称
  agentName: string;
  // info Agent 类型（默认 claudeCode，与主进程 AgentChatContextProvider 默认一致）
  agentType?: string;
  // info 返回回调（用于从聊天视图返回列表）
  onBack?: () => void;
}

// info 面板内部主体：必须在 YunaI18nProvider 内读取翻译并组装面板 props
const AgentChatBody: React.FC<
  AgentChatContentProps & { theme: Theme }
> = ({ agentId, agentName, agentType = 'claudeCode', onBack, theme }) => {
  // info 会话解析（每 Agent 一个确定性会话）
  const { sessionId, phase, retry } = useAgentSessionInit(agentId);
  // info 真实对话数据源（历史 + 实时消息、审批与重试）
  const { source, historyLoading, retryLastTurn } = useAgentChatSource({
    sessionId,
    agentId,
    agentType,
  });

  // info 面板必填 props（真实会话数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({ chat: source });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme });

  // info 头部插槽：返回 + Agent 名称 + 生成状态
  const headerExtra = useMemo(
    () => (
      <AgentChatHeader
        agentName={agentName}
        onBack={onBack}
        streaming={source.isStreaming}
      />
    ),
    [agentName, onBack, source.isStreaming],
  );

  // info 消息区上方提示：流式错误（可重试）/ 历史加载
  const aboveMessages = useMemo(() => {
    if (source.errorMessage) {
      return (
        <ErrorBar data-testid="agent-chat-error">
          <ErrorText>{source.errorMessage}</ErrorText>
          <Button
            size="small"
            onClick={retryLastTurn}
            disabled={source.isStreaming}
            data-testid="agent-chat-retry"
          >
            重试
          </Button>
        </ErrorBar>
      );
    }
    if (historyLoading) {
      return (
        <HistoryLoadingBar data-testid="agent-history-loading">
          正在加载历史消息…
        </HistoryLoadingBar>
      );
    }
    return null;
  }, [historyLoading, retryLastTurn, source.errorMessage, source.isStreaming]);

  // info 会话解析失败：展示错误态与重试入口
  if (phase === 'error') {
    return (
      <ErrorWrapper>
        <span>会话初始化失败，请重试</span>
        <Button type="primary" onClick={retry} data-testid="session-retry">
          重试
        </Button>
      </ErrorWrapper>
    );
  }

  // info 会话解析/预热中：展示加载态
  if (phase !== 'ready' || !sessionId) {
    return (
      <LoadingWrapper data-testid="agent-session-loading">
        <Spin />
      </LoadingWrapper>
    );
  }

  return (
    <AppShellProviders {...shellProviders}>
      <PanelSurface>
        <AgentChatPanel
          {...panelProps}
          headerExtra={headerExtra}
          aboveMessages={aboveMessages}
        />
      </PanelSurface>
    </AppShellProviders>
  );
};

// info Agent 聊天视图：作用域 + 翻译 + 面板主体
export const AgentChatContent: React.FC<AgentChatContentProps> = (props) => {
  // info 当前应用主题（用于 yuna 作用域配色）
  const { theme } = useUserThemeContext();

  return (
    <PanelFrame>
      <YunaScope theme={theme}>
        <YunaI18nProvider>
          <AgentChatBody {...props} theme={theme} />
        </YunaI18nProvider>
      </YunaScope>
    </PanelFrame>
  );
};

export default AgentChatContent;
