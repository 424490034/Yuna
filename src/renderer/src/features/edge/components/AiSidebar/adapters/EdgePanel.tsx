// info EdgePanel — Edge AI 侧栏容器：作用域 + I18n + 嵌入会话数据源
// info 嵌入会话在 I18n Provider 内创建，保证失败/无模型等提示使用 yuna 本地化文案
import React, { useEffect } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../../ai/yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../../ai/yunaScope/YunaI18nProvider';
import {
  registerUnifiedStreamSender,
  unregisterUnifiedStreamSender,
} from '../../../../../components/ai/shared/transport/unifiedStreamSender';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import { useEdgeYunaChat } from '../hooks/useEdgeYunaChat';
import type { EdgeTabInfo } from '../types';
import { EdgePanelView } from './EdgePanelView';

// info 面板根容器：撑满侧栏并纵向排列
const PanelFrame = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;

  > .yuna-scope {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
`;

// info 组件 Props（当前标签页上下文 + 壳层外观）
export interface EdgePanelProps {
  // info 当前标签页上下文（URL/标题来自 useTabContext）
  tabInfo: EdgeTabInfo | null;
  // info 无标签页上下文时的兜底标题
  title?: string;
  // info 自定义类名（沿用侧栏外层样式）
  className?: string;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 容器宿主 Props（主题由外层注入）
type EdgePanelHostProps = EdgePanelProps & {
  // info 主应用当前主题
  theme: ReturnType<typeof useUserThemeContext>['theme'];
};

// info 容器宿主：在 yuna I18n 内创建嵌入会话并注册统一流发送槽
const EdgePanelHost: React.FC<EdgePanelHostProps> = ({
  tabInfo,
  title,
  onClose,
  theme,
}) => {
  // info yuna 翻译函数（失败/无模型/会话占用等提示使用本地化文案）
  const { t } = useI18n();
  // info 嵌入会话（yuna threads + chat:send + browser 信封）
  const embedded = useEdgeYunaChat({ tabInfo, t });
  const sendMessage = embedded.source.sendMessage;

  // info 注册统一流发送槽（外部引导发送器/E2E 经此触达当前会话）
  useEffect(() => {
    const sender = (text: string, modelId?: string): void => {
      void sendMessage(text, modelId);
    };
    registerUnifiedStreamSender(sender);
    return () => unregisterUnifiedStreamSender(sender);
  }, [sendMessage]);

  return (
    <EdgePanelView
      chat={embedded.source}
      native={embedded.native}
      tabInfo={tabInfo}
      title={title}
      onClose={onClose}
      theme={theme}
    />
  );
};

// info Edge 面板：作用域 + I18n + 嵌入会话宿主 + 主体
export const EdgePanel: React.FC<EdgePanelProps> = (props) => {
  const { theme } = useUserThemeContext();

  return (
    <PanelFrame className={props.className}>
      <YunaScope theme={theme}>
        <YunaI18nProvider>
          <EdgePanelHost
            tabInfo={props.tabInfo}
            title={props.title}
            onClose={props.onClose}
            theme={theme}
          />
        </YunaI18nProvider>
      </YunaScope>
    </PanelFrame>
  );
};
