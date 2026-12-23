// 独立 AI 对话组件入口：作用域主题 + 自持 i18n + 运行时主体
import React from 'react';
import { I18nProvider } from '../i18n/I18nContext';
import { AgentChatScope, useAgentChatColorScheme } from '../theme/AgentChatScope';
import type { AgentChatWidgetProps } from '../types/surface';
import { AgentChatWidgetBody } from './AgentChatWidgetBody';

// 完整组件：外部只需 workspace + surface，其余均可缺省
export const AgentChatWidget: React.FC<AgentChatWidgetProps> = (props) => {
  // 解析明暗方案：显式 prop 优先，缺省跟随宿主 data-color-scheme
  const colorScheme = useAgentChatColorScheme(props.colorScheme);

  return (
    <AgentChatScope colorScheme={colorScheme}>
      <I18nProvider>
        <AgentChatWidgetBody {...props} colorScheme={colorScheme} />
      </I18nProvider>
    </AgentChatScope>
  );
};
