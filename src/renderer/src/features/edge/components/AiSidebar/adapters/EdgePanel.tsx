// info EdgePanel — Edge AI 侧栏内容：YunaScope + I18n + AgentChatPanel 插槽装配
// info 复用 Edge 旧对话内核数据源；元素选择/高亮/截图已从渲染层移除（文件保留至清理阶段）
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  AgentChatPanel,
  AppShellProviders,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../../../../ai/yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../../ai/yunaScope/YunaI18nProvider';
import { useYunaPanelProps } from '../../../../ai/yunaPanel/useYunaPanelProps';
import { useYunaShellProviders } from '../../../../ai/yunaPanel/useYunaShellProviders';
import { sendWithSelectedModel } from '../../../../ai/yunaPanel/modelBridge';
import type { YunaPanelChatSource } from '../../../../ai/yunaPanel/types';
import { QuickActions } from '../../../../ai/components/QuickActions';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import type { EdgeTabInfo } from '../types';
import { EdgeHeader } from './EdgeHeader';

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

// info 组件 Props（宿主真实对话源 + 当前标签页上下文）
export interface EdgePanelProps {
  // info 宿主真实对话数据源
  chat: YunaPanelChatSource;
  // info 当前标签页上下文（URL/标题来自 useTabContext）
  tabInfo: EdgeTabInfo | null;
  // info 无标签页上下文时的兜底标题
  title?: string;
  // info 自定义类名（沿用侧栏外层样式）
  className?: string;
  // info 关闭面板回调
  onClose?: () => void;
}

// info 面板内部主体：必须在 YunaI18nProvider 内才能读取翻译
const EdgePanelBody: React.FC<
  Omit<EdgePanelProps, 'className'> & {
    theme: ReturnType<typeof useUserThemeContext>['theme'];
  }
> = ({ chat, tabInfo, title, onClose, theme }) => {
  // info 快捷指令发送中状态（发送期间防重）
  const [quickActionPending, setQuickActionPending] = useState(false);

  // info 同步门闩：覆盖同一事件循环内的连续点击
  const quickActionPendingRef = useRef(false);

  // info 提取发送回调，避免依赖整个 chat 对象
  const sendMessage = chat.sendMessage;

  // info 内核忙碌或本地门闩未释放时禁止再次发送
  const quickActionBusy = quickActionPending || chat.isStreaming;

  // info 内核已接管（流式开始/消息已出现）时释放本地门闩
  useEffect(() => {
    if (!quickActionPendingRef.current) {
      return;
    }
    if (chat.isStreaming || chat.messages.length > 0) {
      quickActionPendingRef.current = false;
      setQuickActionPending(false);
    }
  }, [chat.isStreaming, chat.messages.length]);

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

  // info 头部插槽：标签上下文、生成状态、会话切换、新建与关闭
  const headerExtra = useMemo(
    () => (
      <EdgeHeader
        tabInfo={tabInfo}
        title={title}
        isStreaming={chat.isStreaming}
        sessions={chat.sessions ?? []}
        activeSessionId={chat.activeSessionId ?? null}
        sessionsLoading={chat.sessionsLoading}
        onCreateSession={chat.createSession}
        onSelectSession={chat.selectSession}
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
      tabInfo,
      title,
    ],
  );

  // info 欢迎态快捷指令：仅在无对话时展示，点击异步发送
  const aboveMessages = useMemo(
    () =>
      chat.messages.length === 0 && !chat.isStreaming ? (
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
    [
      chat.isStreaming,
      chat.messages.length,
      handleQuickAction,
      quickActionBusy,
    ],
  );

  // info 面板必填 props（真实数据 + yuna 约定空值）
  const panelProps = useYunaPanelProps({ chat });
  // info 面板所需真实壳上下文
  const shellProviders = useYunaShellProviders({ theme });

  return (
    <AppShellProviders {...shellProviders}>
      <PanelSurface>
        <AgentChatPanel {...panelProps} headerExtra={headerExtra} aboveMessages={aboveMessages} />
      </PanelSurface>
    </AppShellProviders>
  );
};

// info Edge 面板：作用域 + I18n + 主体
export const EdgePanel: React.FC<EdgePanelProps> = (props) => {
  const { theme } = useUserThemeContext();

  return (
    <PanelFrame className={props.className}>
      <YunaScope theme={theme}>
        <YunaI18nProvider>
          <EdgePanelBody
            chat={props.chat}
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
