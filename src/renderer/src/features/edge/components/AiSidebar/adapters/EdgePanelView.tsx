// info Edge 面板主体：与 IDE 编辑器右抽屉同一套 DOM（对话 Tab 栏 + editor-rail 面板）
// info 线程切换/重命名/删除/检索由 useEmbeddedChatRail 装配，消息/审批/模型来自嵌入会话
import React, { useMemo } from 'react';
import { AppShellProviders, useI18n } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useEmbeddedChatRail } from '../../../../ai/yunaPanel/useEmbeddedChatRail';
import { EmbeddedChatDock } from '../../../../ai/yunaPanel/EmbeddedChatDock';
import { useYunaPanelProps } from '../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../ai/yunaPanel/useYunaShellProviders';
import { useYunaModelVision } from '../../../../ai/yunaPanel/modelBridge';
import { EmbeddedEmptyLogo } from '../../../../ai/components/EmbeddedEmptyLogo';
import type { EdgeYunaChatResult } from '../types';
import type { useUserThemeContext } from '../../../../../providers/userThemeConfig';

// info 面板主体 Props（嵌入会话 + 当前工作区根 + 宿主外观）
export interface EdgePanelViewProps {
  // info 嵌入会话（线程/原生运行态/capabilities 发送）
  embedded: EdgeYunaChatResult;
  // info 当前项目根（线程归属与工作区作用域）
  workspacePath?: string;
  // info 关闭面板回调（由 rail 的额外动作触发）
  onClose?: () => void;
  // info 主应用主题（作用域与应用一致）
  theme: ReturnType<typeof useUserThemeContext>['theme'];
}

// info Edge 面板主体：装配对话 Tab 栏与 yuna 面板
export const EdgePanelView: React.FC<EdgePanelViewProps> = ({
  embedded,
  workspacePath,
  onClose,
  theme,
}) => {
  // info yuna 翻译函数（Tab 栏与面板文案使用本地化文案）
  const { t } = useI18n();
  // info 面板对话数据源
  const chat = embedded.source;
  // info 当前模型是否支持图片输入
  const imageUploadSupported = useYunaModelVision(embedded.native.currentThreadModelId ?? '');

  // info 对话消息数：原生会话直接消费线程消息
  const messageCount = embedded.native.persistedMessages.length;

  // info 对话 Tab 栏：线程列表/切换/新建/重命名/删除/检索与关闭按钮
  const rail = useEmbeddedChatRail({
    t,
    shell: embedded.shell,
    threads: embedded.threadsApi.threads.threads,
    currentId: embedded.threadsApi.threads.currentId,
    workspaceRoot: workspacePath,
    selectThread: embedded.threadsApi.selectThread,
    createThread: embedded.threadsApi.createThread,
    refreshThreads: async () => {
      await embedded.threadsApi.threads.refreshThreads();
    },
    awaitingReply: embedded.native.awaitingReply,
    onClose,
  });

  // info 空态占位：仅一个居中 logo（无背景、无快捷指令）
  const aboveMessages = useMemo(
    () => (messageCount === 0 && !chat.isStreaming ? <EmbeddedEmptyLogo /> : null),
    [chat.isStreaming, messageCount],
  );

  // info 面板必填 props（真实数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath,
    composerLocked: false,
    imageUploadSupported,
  });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath });

  return (
    <AppShellProviders {...shellProviders}>
      <EmbeddedChatDock rail={rail} panel={panelProps} aboveMessages={aboveMessages} />
    </AppShellProviders>
  );
};
