// info EdgePanel — Edge AI 侧栏容器：作用域 + I18n + 嵌入会话数据源
// info 嵌入会话在 I18n Provider 内创建，保证失败/无模型等提示使用 yuna 本地化文案
import React, { useEffect, useMemo, useRef } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { resolveAiShellPalette } from '../../../../../styles/aiShellTheme';
import { YunaScope } from '../../../../ai/yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../../ai/yunaScope/YunaI18nProvider';
import {
  registerUnifiedStreamSender,
  unregisterUnifiedStreamSender,
} from '../../../../../components/ai/shared/transport/unifiedStreamSender';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import { useContextProject } from '../../../../ai/yunaPanel/useContextProject';
import { useEdgeYunaChat } from '../hooks/useEdgeYunaChat';
import {
  clearEdgeYunaProbe,
  setEdgeYunaProbe,
} from '../utils/edgeYunaProbe';
import type { EdgeTabInfo } from '../types';
import type { EdgeWebViewRef } from '../../EdgeWebView';
import { EdgePanelView } from './EdgePanelView';

// info 面板根容器：撑满侧栏并纵向排列，底色跟随主应用主题
const PanelFrame = styled.div<{ $background: string }>`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background-color: ${({ $background }) => $background};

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
  // info 当前工作区根（缺省时从窗口工作区读取）
  workspacePath?: string;
  // info 旧 Edge 会话 id（临时兼容 E2E harness，P4 迁移到 yuna 后删除）
  legacySessionId?: string;
  // info 读取当前 WebView 引用（截图入口使用）
  getWebViewRef?: () => EdgeWebViewRef | null;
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
  workspacePath,
  legacySessionId = '',
  title,
  getWebViewRef,
  onClose,
  theme,
}) => {
  // info yuna 翻译函数（失败/无模型/会话占用等提示使用本地化文案）
  const { t } = useI18n();
  // info 上下文项目：优先当前工作区，无工作区时用标签页主机名解释来源
  const project = useContextProject({ kind: 'edge', workspacePath, tabInfo });
  // info 当前生效项目根（无项目时安全降级为空）
  const projectPath = project.projectPath ?? undefined;
  // info 项目栏参数（保持引用稳定，避免头部插槽重复渲染）
  const projectBar = useMemo(
    () => ({
      projectLabel: project.projectLabel,
      projectBusy: project.projectBusy,
      projectError: project.error,
      onSelectProject: project.selectProject,
    }),
    [project.error, project.projectBusy, project.projectLabel, project.selectProject],
  );
  // info 嵌入会话（yuna threads + chat:send + browser 信封 + 截图）
  const embedded = useEdgeYunaChat({ tabInfo, cwd: projectPath, t, getWebViewRef });
  const { sendWithCapabilities } = embedded;
  // info 探针属主：防旧面板卸载时误清空新面板快照
  const probeOwnerRef = useRef<object>({});

  // info 注册统一流发送槽（外部引导发送器/E2E 经此触达当前会话，capabilities 原样透传）
  useEffect(() => {
    const sender = (
      text: string,
      modelId?: string,
      capabilities?: Record<string, unknown>,
    ): void => {
      void sendWithCapabilities(text, modelId, capabilities);
    };
    registerUnifiedStreamSender(sender);
    return () => unregisterUnifiedStreamSender(sender);
  }, [sendWithCapabilities]);

  // info 同步 yuna 线程/流式状态到 E2E 诊断探针（旧会话 id 仅作兼容字段）
  const { currentId, awaitingReply, persistedMessages } = embedded.native;
  useEffect(() => {
    setEdgeYunaProbe(probeOwnerRef.current, {
      legacySessionId,
      yunaThreadId: currentId ?? '',
      isStreaming: awaitingReply,
      messageCount: persistedMessages.length,
      autoApprove: embedded.autoApproveActive,
      unsupportedCapabilities: embedded.unsupportedCapabilities,
    });
  }, [
    awaitingReply,
    currentId,
    embedded.autoApproveActive,
    embedded.unsupportedCapabilities,
    legacySessionId,
    persistedMessages.length,
  ]);

  // info 卸载时仅清空本面板写入的探针
  useEffect(() => {
    const owner = probeOwnerRef.current;
    return () => clearEdgeYunaProbe(owner);
  }, []);

  return (
    <EdgePanelView
      chat={embedded.source}
      native={embedded.native}
      screenshot={embedded.screenshot}
      tabInfo={tabInfo}
      title={title}
      workspacePath={projectPath}
      projectBar={projectBar}
      onClose={onClose}
      theme={theme}
    />
  );
};

// info Edge 面板：作用域 + I18n + 嵌入会话宿主 + 主体
export const EdgePanel: React.FC<EdgePanelProps> = (props) => {
  const { theme } = useUserThemeContext();

  // info 壳层配色：侧栏底色随主题切换，浅色面板不再透出暗色壳
  const shellPalette = useMemo(() => resolveAiShellPalette(theme), [theme]);

  return (
    <PanelFrame
      className={props.className}
      data-shell-theme={theme}
      $background={shellPalette.background}
    >
      <YunaScope theme={theme}>
        <YunaI18nProvider>
          <EdgePanelHost
            tabInfo={props.tabInfo}
            workspacePath={props.workspacePath}
            legacySessionId={props.legacySessionId}
            title={props.title}
            getWebViewRef={props.getWebViewRef}
            onClose={props.onClose}
            theme={theme}
          />
        </YunaI18nProvider>
      </YunaScope>
    </PanelFrame>
  );
};
