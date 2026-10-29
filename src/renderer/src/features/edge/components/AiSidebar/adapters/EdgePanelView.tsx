// info Edge 面板主体：与 IDE 编辑器右抽屉同一套 DOM（对话 Tab 栏 + editor-rail 面板）
// info 线程切换/重命名/删除/检索由 useEmbeddedChatRail 装配，消息/审批/模型来自嵌入会话
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppShellProviders, useI18n } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useEmbeddedChatRail } from '../../../../ai/yunaPanel/useEmbeddedChatRail';
import { EmbeddedChatDock } from '../../../../ai/yunaPanel/EmbeddedChatDock';
import { useYunaPanelProps } from '../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../ai/yunaPanel/useYunaShellProviders';
import { sendWithSelectedModel, useYunaModelVision } from '../../../../ai/yunaPanel/modelBridge';
import { QuickActions } from '../../../../ai/components/QuickActions';
import type { EdgeYunaChatResult } from '../types';
import type { useUserThemeContext } from '../../../../../providers/userThemeConfig';

// info 快捷指令防重容器：发送期间降透明度并阻止鼠标交互
const QuickActionsGuard = styled.div<{ $pending: boolean }>`
  position: relative;
  opacity: ${({ $pending }) => ($pending ? 0.6 : 1)};
  pointer-events: ${({ $pending }) => ($pending ? 'none' : 'auto')};
`;

// info 快捷指令门闩兜底释放时长（内核未上报流式/消息时避免永久锁定）
const QUICK_ACTION_FALLBACK_MS = 3000;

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
  // info 快捷指令发送中状态（发送期间防重）
  const [quickActionPending, setQuickActionPending] = useState(false);
  // info 当前模型是否支持图片输入
  const imageUploadSupported = useYunaModelVision(embedded.native.currentThreadModelId ?? '');

  // info 同步门闩：覆盖同一事件循环内的连续点击
  const quickActionPendingRef = useRef(false);

  // info 提取发送回调，避免依赖整个 chat 对象
  const sendMessage = chat.sendMessage;

  // info 对话消息数：原生会话直接消费线程消息
  const messageCount = embedded.native.persistedMessages.length;

  // info 内核忙碌或本地门闩未释放时禁止再次发送
  const quickActionBusy = quickActionPending || chat.isStreaming;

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

  // info 内核已接管（流式开始/消息已出现）时释放本地门闩
  useEffect(() => {
    if (!quickActionPendingRef.current) {
      return;
    }
    if (chat.isStreaming || messageCount > 0) {
      quickActionPendingRef.current = false;
      setQuickActionPending(false);
    }
  }, [chat.isStreaming, messageCount]);

  // info 内核未上报任何状态时的兜底释放，避免门闩永久锁定
  useEffect(() => {
    if (!quickActionPending) {
      return;
    }
    const timer = window.setTimeout(() => {
      quickActionPendingRef.current = false;
      setQuickActionPending(false);
    }, QUICK_ACTION_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [quickActionPending]);

  // info 点击快捷指令：发送期间禁止重复点击（返回 Promise 时等到流结束）
  const handleQuickAction = useCallback(
    async (prompt: string) => {
      if (quickActionPendingRef.current || chat.isStreaming) {
        return;
      }
      quickActionPendingRef.current = true;
      setQuickActionPending(true);
      try {
        const result = sendWithSelectedModel(sendMessage, prompt);
        if (result) {
          await result;
          quickActionPendingRef.current = false;
          setQuickActionPending(false);
        }
      } catch {
        // info 发送异常：立即释放门闩，允许用户重试
        quickActionPendingRef.current = false;
        setQuickActionPending(false);
      }
    },
    [chat.isStreaming, sendMessage],
  );

  // info 欢迎态快捷指令：仅在无对话时展示，点击异步发送
  const aboveMessages = useMemo(
    () =>
      messageCount === 0 && !chat.isStreaming ? (
        <QuickActionsGuard
          data-testid="quick-actions-guard"
          $pending={quickActionBusy}
          aria-busy={quickActionBusy}
          inert={quickActionBusy ? true : undefined}
        >
          <QuickActions
            onSelect={(prompt) => {
              void handleQuickAction(prompt);
            }}
          />
        </QuickActionsGuard>
      ) : null,
    [chat.isStreaming, handleQuickAction, messageCount, quickActionBusy],
  );

  // info 面板必填 props（真实数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({
    chat,
    native: embedded.native,
    workspacePath,
    composerLocked: quickActionPending,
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
