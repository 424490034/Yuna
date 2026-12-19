// info TerminalPanel — 终端 AI 抽屉内容：YunaScope + I18n + 壳 Provider + 统一对话抽屉
// info 线程与对话同口径 IDE 编辑器右抽屉；终端差异仅在发送时注入 feature 信封
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  AppShellProviders,
  useI18n,
} from '../../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../../../ai/yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../../../ai/yunaScope/YunaI18nProvider';
import { EmbeddedChatDock } from '../../../../../ai/yunaPanel/EmbeddedChatDock';
import { useEmbeddedChatRail } from '../../../../../ai/yunaPanel/useEmbeddedChatRail';
import { useYunaEmbeddedChat } from '../../../../../ai/yunaPanel/useYunaEmbeddedChat';
import { useYunaPanelProps } from '../../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../../ai/yunaPanel/useYunaShellProviders';
import { useYunaFeatureWorkspace } from '../../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import type { YunaFeatureWorkspaceKind } from '../../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import { useContextProject } from '../../../../../ai/yunaPanel/useContextProject';
import type { Theme } from '../../../../../../consts/theme';
import { useAiDrawerTheme } from '../../../../../../styles/aiShellTheme';
import { useYunaModelVision } from '../../../../../ai/yunaPanel/modelBridge';
import { EmbeddedEmptyLogo } from '../../../../../ai/components/EmbeddedEmptyLogo';

// info 面板根容器：撑满抽屉并纵向排列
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

// info 组件 Props（抽屉只传终端上下文，会话数据由 yuna threads 自管理）
export interface TerminalPanelProps {
  // info 抽屉可见性（收起时对辅助技术隐藏内容）
  visible: boolean;
  // info 关闭面板回调
  onClose?: () => void;
  // info 抽屉固定工作区类型（命令提示符 / 终端集成）
  workspaceKind: YunaFeatureWorkspaceKind;
  // info 当前终端工作目录
  workspacePath?: string;
  // info 当前终端会话标识（featureContext.sessionKey）
  terminalSessionKey?: string;
  // info 当前终端标签标题（featureContext.terminalTitle）
  terminalTitle?: string;
  // info 读取当前终端输出快照（取不到时返回空串/undefined）
  getTerminalSnapshot?: () => string | undefined;
}

// info 面板内部主体：必须在 YunaI18nProvider 内才能读取翻译
const TerminalPanelBody: React.FC<
  Omit<TerminalPanelProps, 'visible'> & {
    theme: Theme;
  }
> = ({
  onClose,
  workspaceKind,
  workspacePath,
  terminalSessionKey,
  terminalTitle,
  getTerminalSnapshot,
  theme,
}) => {
  // info 面板翻译函数（yuna I18n 作用域内）
  const { t } = useI18n();
  // info 抽屉固定工作区（线程/文件/知识库按此隔离，不可切换）
  const featureWorkspace = useYunaFeatureWorkspace(workspaceKind);
  // info 本轮联网搜索开关（Composer + 菜单受控）
  const [webSearch, setWebSearch] = useState(false);
  // info 上下文项目：终端 cwd 用于 featureContext，不改变线程固定工作区
  const project = useContextProject({ kind: 'terminal', cwd: workspacePath, workspacePath });
  // info 当前生效项目根（无项目时安全降级为空）
  const projectPath = project.projectPath ?? undefined;
  // info 嵌入会话：线程归属固定工作区，终端 cwd 仍随终端上下文透传
  const embedded = useYunaEmbeddedChat({
    mode: 'resident',
    cwd: projectPath,
    threadWorkspaceRoot: featureWorkspace,
    getTerminalSnapshot,
    sessionKey: terminalSessionKey,
    terminalTitle,
    webSearch: webSearch ? true : undefined,
    t,
  });
  // info 面板对话数据源
  const chat = embedded.source;
  // info 线程列表刷新回调：rail 只关心刷新完成，忽略返回的当前线程 id
  const handleRefreshThreads = useCallback(async () => {
    await embedded.threadsApi.threads.refreshThreads();
  }, [embedded.threadsApi.threads]);

  // info 对话 Tab 栏：与 IDE 编辑器右抽屉同一套线程 UI，关闭按钮由 rail 提供
  const rail = useEmbeddedChatRail({
    t,
    shell: embedded.shell,
    threads: embedded.threadsApi.threads.threads,
    currentId: embedded.threadsApi.threads.currentId,
    workspaceRoot: featureWorkspace,
    selectThread: embedded.threadsApi.selectThread,
    createThread: embedded.threadsApi.createThread,
    refreshThreads: handleRefreshThreads,
    awaitingReply: embedded.native.awaitingReply,
    onClose,
  });

  // info 空态占位：仅一个居中 logo（无背景、无快捷指令）
  const aboveMessages = useMemo(
    () =>
      embedded.native.persistedMessages.length === 0 && !chat.isStreaming ? (
        <EmbeddedEmptyLogo />
      ) : null,
    [chat.isStreaming, embedded.native.persistedMessages.length],
  );

  // info 当前模型是否支持图片输入（图片入口按能力显隐）
  const imageUploadSupported = useYunaModelVision(
    embedded.native.currentThreadModelId ?? '',
  );
  // info 面板必填 props（真实数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath: featureWorkspace ?? projectPath,
    composerLocked: false,
    imageUploadSupported,
    webSearch,
    onWebSearchChange: setWebSearch,
  });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath: featureWorkspace });

  return (
    <AppShellProviders {...shellProviders}>
      <EmbeddedChatDock rail={rail} panel={panelProps} aboveMessages={aboveMessages} />
    </AppShellProviders>
  );
};

// info 终端面板：作用域 + I18n + 主体
export const TerminalPanel: React.FC<TerminalPanelProps> = (props) => {
  // info 主应用当前主题
  const theme = useAiDrawerTheme();

  return (
    <PanelFrame aria-hidden={!props.visible}>
      <YunaScope theme={theme}>
        <YunaI18nProvider>
          <TerminalPanelBody {...props} theme={theme} />
        </YunaI18nProvider>
      </YunaScope>
    </PanelFrame>
  );
};
