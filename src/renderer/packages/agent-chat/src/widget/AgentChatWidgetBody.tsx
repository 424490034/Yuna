// Widget 主体：在 I18nProvider 内创建运行时，按形态选择 full 双栏或 compact 抽屉布局
import React from 'react';
import { AppShellProviders } from '../panelEntry';
import { useAgentChatRuntime } from '../runtime/useAgentChatRuntime';
import { EmbeddedChatDock } from '../runtime/EmbeddedChatDock';
import type { AgentChatColorScheme, AgentChatWidgetProps } from '../types/surface';
import { AgentChatFullLayout } from './AgentChatFullLayout';

// 主体属性：明暗方案已由外层解析
export interface AgentChatWidgetBodyProps extends Omit<AgentChatWidgetProps, 'colorScheme'> {
  // 已解析的明暗方案
  colorScheme: AgentChatColorScheme;
}

// Widget 主体实现
export const AgentChatWidgetBody: React.FC<AgentChatWidgetBodyProps> = ({
  workspace,
  surface,
  variant,
  adapter,
  slots,
  colorScheme,
  initialThreadId,
  onClose,
}) => {
  // 独立对话运行时（面板属性 / 顶栏属性 / 壳上下文）
  const runtime = useAgentChatRuntime({
    workspace,
    surface,
    variant,
    adapter,
    colorScheme,
    initialThreadId,
    onClose,
  });

  return (
    <AppShellProviders {...runtime.shellProviders}>
      {runtime.state.variant === 'full' ? (
        <AgentChatFullLayout rail={runtime.rail} panel={runtime.panelProps} slots={slots} />
      ) : (
        <EmbeddedChatDock
          rail={runtime.rail}
          panel={runtime.panelProps}
          aboveMessages={slots?.aboveMessages}
          senderPrefix={slots?.senderPrefix}
          headerExtra={slots?.headerExtra}
          footer={slots?.footer}
        />
      )}
    </AppShellProviders>
  );
};
