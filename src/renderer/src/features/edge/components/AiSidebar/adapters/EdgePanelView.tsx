// info Edge 面板主体：yuna AgentChatPanel 插槽装配（必须在 YunaI18nProvider 内渲染）
// info 消息/审批/会话全部来自嵌入会话数据源；元素选择/高亮/截图入口已移除（文件保留至清理阶段）
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  AgentChatPanel,
  AppShellProviders,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaPanelProps } from '../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../ai/yunaPanel/useYunaShellProviders';
import { sendWithSelectedModel, useYunaModelVision } from '../../../../ai/yunaPanel/modelBridge';
import type { YunaPanelChatSource, YunaPanelNativeRuntime } from '../../../../ai/yunaPanel/types';
import type { ContextProjectBarProps } from '../../../../ai/yunaPanel/ContextProjectBar';
import { QuickActions } from '../../../../ai/components/QuickActions';
import type { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import type { EdgeScreenshotApi, EdgeTabInfo } from '../types';
import { EdgeHeader } from './EdgeHeader';

// info 面板主体：让 AgentChatPanel 在侧栏内撑满可用高度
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

// info 快捷指令门闩兜底释放时长（内核未上报流式/消息时避免永久锁定）
const QUICK_ACTION_FALLBACK_MS = 3000;

// info 面板主体 Props（宿主真实对话源 + 当前标签页上下文）
export interface EdgePanelViewProps {
  // info 宿主真实对话数据源
  chat: YunaPanelChatSource;
  // info 原生 yuna 运行态（提供时消息/审批直接来自线程）
  native?: YunaPanelNativeRuntime;
  // info 截图状态与动作（一次性附加，发送后清空）
  screenshot?: EdgeScreenshotApi;
  // info 当前标签页上下文（URL/标题来自 useTabContext）
  tabInfo: EdgeTabInfo | null;
  // info 无标签页上下文时的兜底标题
  title?: string;
  // info 当前项目根（无项目时为空）
  workspacePath?: string;
  // info 项目栏（缺省不渲染）
  projectBar?: ContextProjectBarProps;
  // info 关闭面板回调
  onClose?: () => void;
  // info 主应用主题（作用域与应用一致）
  theme: ReturnType<typeof useUserThemeContext>['theme'];
}

// info Edge 面板主体：数据源由上层容器注入
export const EdgePanelView: React.FC<EdgePanelViewProps> = ({
  chat,
  native,
  screenshot,
  tabInfo,
  title,
  workspacePath,
  projectBar,
  onClose,
  theme,
}) => {
  // info 快捷指令发送中状态（发送期间防重）
  const [quickActionPending, setQuickActionPending] = useState(false);
  // info 当前模型是否支持图片输入（截图入口按能力显隐）
  const imageUploadSupported = useYunaModelVision(native?.currentThreadModelId ?? '');

  // info 同步门闩：覆盖同一事件循环内的连续点击
  const quickActionPendingRef = useRef(false);

  // info 提取发送回调，避免依赖整个 chat 对象
  const sendMessage = chat.sendMessage;

  // info 对话消息数：原生会话直接消费线程消息
  const messageCount = native ? native.persistedMessages.length : chat.messages.length;

  // info 内核忙碌或本地门闩未释放时禁止再次发送
  const quickActionBusy = quickActionPending || chat.isStreaming;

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

  // info 头部插槽：标签上下文、截图、生成状态、会话切换、新建与关闭
  const headerExtra = useMemo(
    () => (
      <EdgeHeader
        tabInfo={tabInfo}
        title={title}
        isStreaming={chat.isStreaming}
        sessions={chat.sessions ?? []}
        activeSessionId={chat.activeSessionId ?? null}
        sessionsLoading={chat.sessionsLoading}
        screenshotSupported={imageUploadSupported}
        screenshotId={screenshot?.screenshotId ?? null}
        screenshotPending={screenshot?.capturing ?? false}
        screenshotError={screenshot?.error ?? null}
        onCaptureScreenshot={screenshot?.capture}
        onCreateSession={chat.createSession}
        onSelectSession={chat.selectSession}
        projectBar={projectBar}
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
      imageUploadSupported,
      onClose,
      projectBar,
      screenshot?.capture,
      screenshot?.capturing,
      screenshot?.error,
      screenshot?.screenshotId,
      tabInfo,
      title,
    ],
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
    native,
    workspacePath,
    composerLocked: quickActionPending,
    imageUploadSupported,
  });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme, workspacePath });

  return (
    <AppShellProviders {...shellProviders}>
      <PanelSurface>
        <AgentChatPanel {...panelProps} headerExtra={headerExtra} aboveMessages={aboveMessages} />
      </PanelSurface>
    </AppShellProviders>
  );
};
