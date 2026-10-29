// info WallpaperPanel — 壁纸 AI 抽屉内容：YunaScope + I18n + 统一 IDE 对话抽屉
// info 会话/流式/历史全部走 yuna threads + chat:send，并携带壁纸 feature 信封；快捷指令直接走同一发送路径
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  AppShellProviders,
  useI18n,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../../ai/yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../../ai/yunaScope/YunaI18nProvider';
import { useYunaEmbeddedChat } from '../../../../ai/yunaPanel/useYunaEmbeddedChat';
import { useEmbeddedChatRail } from '../../../../ai/yunaPanel/useEmbeddedChatRail';
import { EmbeddedChatDock } from '../../../../ai/yunaPanel/EmbeddedChatDock';
import { useYunaPanelProps } from '../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../ai/yunaPanel/useYunaShellProviders';
import { useContextProject } from '../../../../ai/yunaPanel/useContextProject';
import type { Theme } from '../../../../../consts/theme';
import { AI_DRAWER_THEME } from '../../../../../styles/aiShellTheme';
import {
  sendWithSelectedModel,
  useYunaModelVision,
} from '../../../../ai/yunaPanel/modelBridge';
import { QuickActions } from '../../../../ai/components/QuickActions';
import type { QuickActionGroup } from '../../../../ai/components/QuickActions';

import { WALLPAPER_QUICK_ACTIONS } from '../consts';
import { createWallpaperEnvelopeShell } from '../wallpaperFeatureEnvelope';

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

// info 快捷指令防重容器：发送期间降透明度并阻止鼠标交互
const QuickActionsGuard = styled.div<{ $pending: boolean }>`
  position: relative;
  opacity: ${({ $pending }) => ($pending ? 0.6 : 1)};
  pointer-events: ${({ $pending }) => ($pending ? 'none' : 'auto')};
`;

// info 壁纸快捷指令 → QuickActions 分组（description 即发送文本）
const WALLPAPER_QUICK_ACTION_GROUPS: QuickActionGroup[] = [
  {
    key: WALLPAPER_QUICK_ACTIONS.key,
    title: WALLPAPER_QUICK_ACTIONS.label,
    items: WALLPAPER_QUICK_ACTIONS.children.map((item) => ({
      key: item.key,
      label: item.label,
      prompt: item.description,
    })),
  },
];

// info 组件 Props（抽屉只传可见性与关闭回调，会话数据由 yuna threads 自管理）
export interface WallpaperPanelProps {
  // info 抽屉可见性（收起时对辅助技术隐藏内容）
  visible: boolean;
  // info 已配置的壁纸项目目录（缺省时回落到当前工作区）
  workspacePath?: string;
  // info 关闭面板回调（由对话 Tab 栏的关闭按钮触发）
  onClose?: () => void;
}

// info 面板内部主体：必须在 YunaI18nProvider 内才能读取翻译
const WallpaperPanelBody: React.FC<
  Omit<WallpaperPanelProps, 'visible'> & {
    theme: Theme;
  }
> = ({ workspacePath, onClose, theme }) => {
  // info 面板翻译函数（yuna I18n 作用域内）
  const { t } = useI18n();
  // info 上下文项目：使用已配置壁纸目录，缺省回落到当前工作区
  const project = useContextProject({ kind: 'wallpaper', workspacePath });
  // info 当前生效项目根（无项目时安全降级为空）
  const projectPath = project.projectPath ?? undefined;

  // info 嵌入会话：yuna threads + chat:send 流式，携带壁纸 feature 信封（快捷动作上下文）
  const embedded = useYunaEmbeddedChat({
    cwd: projectPath,
    t,
    panelLabel: '壁纸面板',
    createEnvelopeShell: createWallpaperEnvelopeShell,
  });
  // info 面板对话数据源
  const chat = embedded.source;

  // info 快捷指令发送中状态（首问建会期间防重）
  const [quickActionPending, setQuickActionPending] = useState(false);

  // info 提取发送回调，避免 deps 直接引用 chat 对象
  const sendMessage = chat.sendMessage;

  // info 点击快捷指令：自动建会 → 发送同一路径，异步期间禁止重复点击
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
            groups={WALLPAPER_QUICK_ACTION_GROUPS}
            onSelect={(prompt) => {
              void handleQuickAction(prompt);
            }}
          />
        </QuickActionsGuard>
      ) : null,
    [chat.isStreaming, embedded.native.persistedMessages.length, handleQuickAction, quickActionPending],
  );

  // info 当前模型是否支持图片输入（壁纸入口无 workspace，附件仍走全局目录）
  const imageUploadSupported = useYunaModelVision(
    embedded.native.currentThreadModelId ?? '',
  );
  // info 面板必填 props（yuna 原生消息 + 审批 + 重试，真实数据；快捷指令建会期间锁输入区）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath: projectPath,
    composerLocked: quickActionPending,
    imageUploadSupported,
  });
  // info yuna 线程列表刷新入口
  const refreshThreadsApi = embedded.threadsApi.threads.refreshThreads;
  // info 刷新线程列表（统一为无返回值，供对话 Tab 栏调用）
  const refreshThreads = useCallback(async (): Promise<void> => {
    await refreshThreadsApi();
  }, [refreshThreadsApi]);
  // info 对话 Tab 栏属性装配（线程列表/切换/新建/关闭与 IDE 编辑器右抽屉一致）
  const rail = useEmbeddedChatRail({
    t,
    shell: embedded.shell,
    threads: embedded.threadsApi.threads.threads,
    currentId: embedded.threadsApi.threads.currentId,
    workspaceRoot: projectPath,
    selectThread: embedded.threadsApi.selectThread,
    createThread: embedded.threadsApi.createThread,
    refreshThreads,
    awaitingReply: embedded.native.awaitingReply,
    onClose,
  });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath: projectPath });

  return (
    <AppShellProviders {...shellProviders}>
      <EmbeddedChatDock rail={rail} panel={panelProps} aboveMessages={aboveMessages} />
    </AppShellProviders>
  );
};

// info 壁纸面板：作用域 + I18n + 主体
export const WallpaperPanel: React.FC<WallpaperPanelProps> = (props) => {
  const theme = AI_DRAWER_THEME;

  return (
    <PanelFrame aria-hidden={!props.visible}>
      <YunaScope theme={theme}>
        <YunaI18nProvider>
          <WallpaperPanelBody
            workspacePath={props.workspacePath}
            onClose={props.onClose}
            theme={theme}
          />
        </YunaI18nProvider>
      </YunaScope>
    </PanelFrame>
  );
};
