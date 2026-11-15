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
import { useYunaFeatureWorkspace } from '../../../../ai/yunaPanel/useYunaFeatureWorkspace';
import type { Theme } from '../../../../../consts/theme';
import { useAiDrawerTheme } from '../../../../../styles/aiShellTheme';
import { useYunaModelVision } from '../../../../ai/yunaPanel/modelBridge';
import { EmbeddedEmptyLogo } from '../../../../ai/components/EmbeddedEmptyLogo';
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
> = ({ onClose, theme }) => {
  // info 面板翻译函数（yuna I18n 作用域内）
  const { t } = useI18n();
  // info 抽屉固定工作区（线程/文件/知识库按此隔离，不可切换）
  const featureWorkspace = useYunaFeatureWorkspace('wallpaper');
  // info 本轮联网搜索开关（Composer + 菜单受控）
  const [webSearch, setWebSearch] = useState(false);

  // info 嵌入会话：yuna threads + chat:send 流式，携带壁纸 feature 信封（快捷动作上下文）
  const embedded = useYunaEmbeddedChat({
    cwd: featureWorkspace,
    t,
    panelLabel: '壁纸面板',
    webSearch: webSearch ? true : undefined,
    createEnvelopeShell: createWallpaperEnvelopeShell,
  });
  // info 面板对话数据源
  const chat = embedded.source;

  // info 空态占位：仅一个居中 logo（无背景、无快捷指令）
  const aboveMessages = useMemo(
    () =>
      embedded.native.persistedMessages.length === 0 && !chat.isStreaming ? (
        <EmbeddedEmptyLogo />
      ) : null,
    [chat.isStreaming, embedded.native.persistedMessages.length],
  );

  // info 当前模型是否支持图片输入（壁纸入口无 workspace，附件仍走全局目录）
  const imageUploadSupported = useYunaModelVision(
    embedded.native.currentThreadModelId ?? '',
  );
  // info 面板必填 props（yuna 原生消息 + 审批 + 重试，真实数据；快捷指令建会期间锁输入区）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath: featureWorkspace,
    composerLocked: false,
    imageUploadSupported,
    webSearch,
    onWebSearchChange: setWebSearch,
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
    workspaceRoot: featureWorkspace,
    selectThread: embedded.threadsApi.selectThread,
    createThread: embedded.threadsApi.createThread,
    refreshThreads,
    awaitingReply: embedded.native.awaitingReply,
    onClose,
  });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath: featureWorkspace });

  return (
    <AppShellProviders {...shellProviders}>
      <EmbeddedChatDock rail={rail} panel={panelProps} aboveMessages={aboveMessages} />
    </AppShellProviders>
  );
};

// info 壁纸面板：作用域 + I18n + 主体
export const WallpaperPanel: React.FC<WallpaperPanelProps> = (props) => {
  const theme = useAiDrawerTheme();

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
