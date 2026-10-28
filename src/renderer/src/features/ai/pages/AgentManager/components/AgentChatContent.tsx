// info AgentChatContent — AgentManager 聊天视图，装配 yuna AgentChatPanel
// info 每个 Agent 绑定一个 yuna 线程：切换 Agent 即切换线程，无会话首次发送自动建会
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Spin } from 'antd';
import {
  AgentChatPanel,
  AppShellProviders,
  useI18n,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../yunaScope/YunaI18nProvider';
import { useYunaPanelProps } from '../../../yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../yunaPanel/useYunaShellProviders';
import { useYunaModelVision } from '../../../yunaPanel/modelBridge';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { Theme } from '../../../../../consts/theme';
import { useAgentYunaChat } from '../hooks/useAgentYunaChat';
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

// info 线程绑定加载态
const LoadingWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 线程绑定失败态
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
  // info Agent 运行时类型（透传主进程作为身份标识；缺省 claudeCode）
  agentType?: string;
  // info 返回回调（用于从聊天视图返回列表）
  onBack?: () => void;
}

// info 面板内部主体：必须在 YunaI18nProvider 内读取翻译并组装面板 props
const AgentChatBody: React.FC<
  AgentChatContentProps & { theme: Theme }
> = ({ agentId, agentName, agentType = 'claudeCode', onBack, theme }) => {
  // info yuna 真实翻译函数
  const { t } = useI18n();
  // info 当前 Agent 的 yuna 会话（线程绑定 + 发送 + 流式 + 审批）
  const { source, native, phase, retry } = useAgentYunaChat({ agentId, agentType, t });

  // info 当前模型是否支持图片输入（图片入口按能力显隐）
  const imageUploadSupported = useYunaModelVision();
  // info 面板必填 props（真实原生会话数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({ chat: source, native, imageUploadSupported });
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

  // info 线程绑定失败：展示错误态与重试入口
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

  // info 线程解析中：展示加载态
  if (phase !== 'ready') {
    return (
      <LoadingWrapper data-testid="agent-session-loading">
        <Spin />
      </LoadingWrapper>
    );
  }

  return (
    <AppShellProviders {...shellProviders}>
      <PanelSurface>
        <AgentChatPanel {...panelProps} headerExtra={headerExtra} />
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
