// info OperatingFloor 中心列：AgentAgentCenterColumn + AgentChatPanel 数据装配
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { AgentAgentCenterColumn } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { QuickActions } from '../../../components/QuickActions';
import { OPERATING_FLOOR_QUICK_ACTION_GROUPS } from '../consts/quickActions';
import { useYunaPanelProps } from '../../../yunaPanel/useYunaPanelProps';
import { sendWithSelectedModel, useYunaModelVision } from '../../../yunaPanel/modelBridge';
import type { UseComposerKnowledgeBasesResult } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaPanelChatSource, YunaPanelNativeRuntime } from '../../../yunaPanel/types';
import type { OperatingFloorSidebarProps } from '../hooks/useOperatingFloorSidebar';
import { workspaceDisplayName } from '../utils/workspaceGroups';
import { OperatingFloorWebSearchToggle } from './OperatingFloorWebSearchToggle';

// info 快捷指令防重容器：发送期间降低交互
const QuickActionsGuard = styled.div<{ $pending: boolean }>`
  position: relative;
  opacity: ${({ $pending }) => ($pending ? 0.6 : 1)};
  pointer-events: ${({ $pending }) => ($pending ? 'none' : 'auto')};
`;

// info 快捷指令门闩兜底释放时长
const QUICK_ACTION_FALLBACK_MS = 3000;

// info 中心列属性
export interface OperatingFloorCenterProps {
  // info 面板翻译函数
  t: OperatingFloorSidebarProps['t'];
  // info 对话数据源
  chat: YunaPanelChatSource;
  // info 原生运行态
  native: YunaPanelNativeRuntime;
  // info 当前工作区根
  workspacePath: string | null;
  // info 当前线程标题
  currentThreadTitle: string;
  // info 知识库受控选择
  knowledgeBases: UseComposerKnowledgeBasesResult;
  // info 本轮是否允许联网
  webSearch: boolean;
  // info 写入联网开关
  onWebSearchChange: (next: boolean) => void;
  // info 在文件管理器中打开工作区
  onOpenWorkspaceFolder: (path: string) => void;
}

// info 中心列实现
export const OperatingFloorCenter: React.FC<OperatingFloorCenterProps> = ({
  t,
  chat,
  native,
  workspacePath,
  currentThreadTitle,
  knowledgeBases,
  webSearch,
  onWebSearchChange,
  onOpenWorkspaceFolder,
}) => {
  // info 快捷指令发送中状态
  const [quickActionPending, setQuickActionPending] = useState(false);
  // info 同一事件循环内的连续点击门闩
  const quickActionPendingRef = useRef(false);
  // info 当前模型是否支持图片输入
  const imageUploadSupported = useYunaModelVision(native.currentThreadModelId ?? '');
  // info 发送回调
  const sendMessage = chat.sendMessage;
  // info 对话消息数
  const messageCount = native.persistedMessages.length;
  // info 是否已有对话内容
  const hasConversation = messageCount > 0 || native.awaitingReply;
  // info 内核或本地门闩忙碌
  const quickActionBusy = quickActionPending || native.awaitingReply;

  // info 内核接管后释放本地门闩
  useEffect(() => {
    if (!quickActionPendingRef.current) {
      return;
    }
    if (native.awaitingReply || messageCount > 0) {
      quickActionPendingRef.current = false;
      setQuickActionPending(false);
    }
  }, [messageCount, native.awaitingReply]);

  // info 内核未上报状态时兜底释放门闩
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

  // info 点击快捷指令：发送期间禁止重复触发
  const handleQuickAction = useCallback(
    async (prompt: string) => {
      if (quickActionPendingRef.current || native.awaitingReply) {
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
        quickActionPendingRef.current = false;
        setQuickActionPending(false);
      }
    },
    [native.awaitingReply, sendMessage],
  );

  // info 面板必填 props（原生运行态 + 知识库受控）
  const basePanelProps = useYunaPanelProps({
    chat,
    native,
    workspacePath: workspacePath ?? undefined,
    composerLocked: quickActionPending,
    imageUploadSupported,
  });

  // info 知识库浮层选择常驻宿主，下拉展开时刷新列表
  const plusMenuOpen = basePanelProps.sharedComposerProps.plusMenuOpen;
  const refreshKnowledgeBases = knowledgeBases.refresh;
  useEffect(() => {
    if (plusMenuOpen) {
      void refreshKnowledgeBases();
    }
  }, [plusMenuOpen, refreshKnowledgeBases]);

  // info 合并知识库受控选择到面板浮层
  const panelProps = useMemo(
    () => ({
      ...basePanelProps,
      composerOverlays: basePanelProps.composerOverlays
        ? { ...basePanelProps.composerOverlays, knowledgeBases }
        : { enabled: true, knowledgeBases },
    }),
    [basePanelProps, knowledgeBases],
  );

  // info 输入区前缀：按轮联网开关
  const senderPrefix = useMemo(
    () => (
      <OperatingFloorWebSearchToggle value={webSearch} onChange={onWebSearchChange} />
    ),
    [onWebSearchChange, webSearch],
  );

  // info 空态快捷指令：仅有会话为空且未生成时展示
  const aboveMessages = useMemo(
    () =>
      messageCount === 0 && !native.awaitingReply ? (
        <QuickActionsGuard
          data-testid="quick-actions-guard"
          $pending={quickActionBusy}
          aria-busy={quickActionBusy}
          inert={quickActionBusy ? true : undefined}
        >
          <QuickActions
            groups={OPERATING_FLOOR_QUICK_ACTION_GROUPS}
            onSelect={(prompt) => {
              void handleQuickAction(prompt);
            }}
          />
        </QuickActionsGuard>
      ) : null,
    [handleQuickAction, messageCount, native.awaitingReply, quickActionBusy],
  );

  // info 面板插槽合并
  const chatPanelProps = useMemo(
    () => ({ ...panelProps, aboveMessages, senderPrefix }),
    [aboveMessages, panelProps, senderPrefix],
  );

  return (
    <AgentAgentCenterColumn
      t={t}
      hasConversation={hasConversation}
      workspace={workspacePath}
      workspaceBasename={workspacePath ? workspaceDisplayName(workspacePath) : ''}
      currentThreadTitle={currentThreadTitle}
      onPlanNewIdea={() => undefined}
      hasAgentPlanSidebarContent={false}
      agentRightSidebarOpen={false}
      agentRightSidebarView="plan"
      toggleAgentRightSidebarView={() => undefined}
      onOpenWorkspaceFolder={onOpenWorkspaceFolder}
      onOpenBrowserWindow={() => undefined}
      onLaunchWorkspaceWithTool={() => undefined}
      chatPanelProps={chatPanelProps}
      showRailToggleGroup={false}
      showWorkspaceLauncher={false}
    />
  );
};
