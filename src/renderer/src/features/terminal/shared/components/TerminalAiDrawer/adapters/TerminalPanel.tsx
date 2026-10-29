// info TerminalPanel — 终端 AI 抽屉内容：YunaScope + I18n + AgentChatPanel 插槽装配
// info 保留宿主真实对话数据；计划/团队/审批等 IDE 专属能力由 props 组装层以空值表达
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  AgentChatPanel,
  AppShellProviders,
  useI18n,
} from '../../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../../../ai/yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../../../ai/yunaScope/YunaI18nProvider';
import { useYunaEmbeddedChat } from '../../../../../ai/yunaPanel/useYunaEmbeddedChat';
import { useYunaPanelProps } from '../../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../../ai/yunaPanel/useYunaShellProviders';
import { useContextProject } from '../../../../../ai/yunaPanel/useContextProject';
import { sendWithSelectedModel, useYunaModelVision } from '../../../../../ai/yunaPanel/modelBridge';
import { QuickActions } from '../../../../../ai/components/QuickActions';
import type { QuickActionGroup } from '../../../../../ai/components/QuickActions';
import { useUserThemeContext } from '../../../../../../providers/userThemeConfig';
import { TERMINAL_QUICK_ACTIONS } from '../../../consts/terminalPrompts';
import { TerminalModeSelect } from './TerminalModeSelect';
import type { TerminalAiMode } from './TerminalModeSelect';
import { TerminalPanelHeader } from './TerminalPanelHeader';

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

// info 面板主体：让 AgentChatPanel 在抽屉内撑满可用高度
const PanelSurface = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
`;

// info 快捷指令防重容器：发送期间降透明度并阻止鼠标交互
const QuickActionsGuard = styled.div<{ $pending: boolean }>`
  position: relative;
  opacity: ${({ $pending }) => ($pending ? 0.6 : 1)};
  pointer-events: ${({ $pending }) => ($pending ? 'none' : 'auto')};
`;

// info 终端快捷指令 → QuickActions 分组（description 即发送文本）
const TERMINAL_QUICK_ACTION_GROUPS: QuickActionGroup[] = [
  {
    key: TERMINAL_QUICK_ACTIONS.key,
    title: TERMINAL_QUICK_ACTIONS.label,
    items: TERMINAL_QUICK_ACTIONS.children.map((item) => ({
      key: item.key,
      label: item.label,
      prompt: item.description,
    })),
  },
];

// info 组件 Props（抽屉只传终端上下文，会话数据由 yuna threads 自管理）
export interface TerminalPanelProps {
  // info 抽屉可见性（收起时对辅助技术隐藏内容）
  visible: boolean;
  // info 当前工作模式
  mode?: TerminalAiMode;
  // info 模式切换回调
  onModeChange?: (mode: TerminalAiMode) => void | Promise<void>;
  // info 关闭面板回调
  onClose?: () => void;
  // info 终端标题（用于头部文案）
  terminalTitle?: string;
  // info 当前终端工作目录
  workspacePath?: string;
  // info 当前终端会话标识（featureContext.sessionKey）
  terminalSessionKey?: string;
  // info 读取当前终端输出快照（取不到时返回空串/undefined）
  getTerminalSnapshot?: () => string | undefined;
}

// info 面板内部主体：必须在 YunaI18nProvider 内才能读取翻译
const TerminalPanelBody: React.FC<Omit<TerminalPanelProps, 'visible'> & { theme: ReturnType<typeof useUserThemeContext>['theme'] }> = ({
  mode,
  onModeChange,
  onClose,
  terminalTitle,
  workspacePath,
  terminalSessionKey,
  getTerminalSnapshot,
  theme,
}) => {
  // info 当前生效模式：父级受控优先，否则使用抽屉内部状态
  const [innerMode, setInnerMode] = useState<TerminalAiMode>(mode ?? 'resident');
  const activeMode = mode ?? innerMode;
  // info 面板翻译函数（yuna I18n 作用域内）
  const { t } = useI18n();
  // info 上下文项目：终端 cwd 优先，窗口内切换不挂载全局工作区
  const project = useContextProject({ kind: 'terminal', cwd: workspacePath, workspacePath });
  // info 当前生效项目根（无项目时安全降级为空）
  const projectPath = project.projectPath ?? undefined;
  // info 嵌入会话：yuna threads + chat:send 流式，携带终端 feature 信封
  const embedded = useYunaEmbeddedChat({
    mode: activeMode,
    cwd: projectPath,
    getTerminalSnapshot,
    sessionKey: terminalSessionKey,
    t,
  });
  // info 面板对话数据源
  const chat = embedded.source;
  // info 快捷指令发送中状态（首问建会期间防重）
  const [quickActionPending, setQuickActionPending] = useState(false);
  // info 切换模式：先更新抽屉状态，再通知宿主
  const handleModeChange = useCallback(
    async (nextMode: TerminalAiMode) => {
      setInnerMode(nextMode);
      await onModeChange?.(nextMode);
    },
    [onModeChange],
  );
  // info 提取发送回调，避免 deps 直接引用 chat 对象
  const sendMessage = chat.sendMessage;
  // info 点击快捷指令：异步发送期间禁止重复点击
  const handleQuickAction = useCallback(
    async (prompt: string) => {
      if (quickActionPending) {
        return;
      }
      setQuickActionPending(true);
      try {
        await sendWithSelectedModel(sendMessage, prompt);
      } finally {
        setQuickActionPending(false);
      }
    },
    [quickActionPending, sendMessage],
  );
  // info 头部插槽：标题、生成状态、会话切换、新建与关闭
  const headerExtra = useMemo(
    () => (
      <TerminalPanelHeader
        terminalTitle={terminalTitle}
        isStreaming={chat.isStreaming}
        sessions={chat.sessions ?? []}
        activeSessionId={chat.activeSessionId ?? null}
        sessionsLoading={chat.sessionsLoading}
        onCreateSession={chat.createSession}
        onSelectSession={chat.selectSession}
        projectBar={{
          projectLabel: project.projectLabel,
          projectBusy: project.projectBusy,
          projectError: project.error,
          onSelectProject: project.selectProject,
        }}
        onClose={onClose}
      />
    ),
    [
      chat.activeSessionId,
      chat.createSession,
      chat.isStreaming,
      chat.selectSession,
      chat.sessions,
      chat.sessionsLoading,
      onClose,
      project.error,
      project.projectBusy,
      project.projectLabel,
      project.selectProject,
      terminalTitle,
    ],
  );

  // info 输入框前缀：模式选择器
  const senderPrefix = useMemo(
    () => <TerminalModeSelect mode={activeMode} onChange={handleModeChange} />,
    [activeMode, handleModeChange],
  );

  // info 欢迎态快捷指令：仅在无对话时展示，点击异步发送
  const aboveMessages = useMemo(
    () =>
      embedded.native.persistedMessages.length === 0 && !chat.isStreaming ? (
        <QuickActionsGuard
          data-testid="quick-actions-guard"
          $pending={quickActionPending}
          aria-busy={quickActionPending}
          inert={quickActionPending ? true : undefined}
        >
          <QuickActions
            groups={TERMINAL_QUICK_ACTION_GROUPS}
            onSelect={(prompt) => {
              void handleQuickAction(prompt);
            }}
          />
        </QuickActionsGuard>
      ) : null,
    [chat.isStreaming, embedded.native.persistedMessages.length, handleQuickAction, quickActionPending],
  );

  // info 当前模型是否支持图片输入（图片入口按能力显隐）
  const imageUploadSupported = useYunaModelVision(
    embedded.native.currentThreadModelId ?? '',
  );
  // info 面板必填 props（真实数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath: projectPath,
    composerLocked: quickActionPending,
    imageUploadSupported,
  });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath: projectPath });

  return (
    <AppShellProviders {...shellProviders}>
      <PanelSurface>
        <AgentChatPanel
          {...panelProps}
          headerExtra={headerExtra}
          senderPrefix={senderPrefix}
          aboveMessages={aboveMessages}
        />
      </PanelSurface>
    </AppShellProviders>
  );
};

// info 终端面板：作用域 + I18n + 主体
export const TerminalPanel: React.FC<TerminalPanelProps> = (props) => {
  const { theme } = useUserThemeContext();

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
