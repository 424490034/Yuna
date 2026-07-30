import React, { useMemo, useState, useEffect, useRef } from 'react';
import styled from 'styled-components';
import type { AxiosResponse } from 'axios';
import {
  BranchesOutlined,
  FileTextOutlined,
  SettingOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { UnifiedAiChatPanel } from '../../../../components/ai/shared/UnifiedAiChatPanel';
import { ChatShell } from '../../../../components/ai/shared/ChatShell';
import { ConversationsResourceList } from '../../../../components/ai/shared/ResourceList/ConversationsResourceList';
import { RightPanel } from '../../../../components/ai/shared/RightPanel';
import { RightPanelProvider } from '../../../../components/ai/shared/RightPanel/RightPanelProvider';
import { RightPanelContentCard } from '../../../../components/ai/shared/RightPanel/RightPanelContentCard';
import { useAppAiPanel } from './hooks/useAppAiPanel';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { useChatKnowledgeBaseScope } from '../../../../hooks/useChatKnowledgeBaseScope';
import { useAIKnowledgeList } from '../../../../apis/ai/knowledge';
import type { TracePanePayload } from '../TraceSettings/components/TracePane';
import { useTraceSettings } from '../TraceSettings/hooks/useTraceSettings';
import { AiSharedThemeProvider } from '../../../../components/ai/shared/providers/AiSharedThemeProvider';
import { XProviderWrapper } from '../../../../components/ai/shared/providers/XProviderWrapper';
import { useGetSessionTraceId } from '../../../../apis/ai/sessions';
import type { RightPanelCapability } from '../../../../components/ai/shared/RightPanel/rightPanelTypes';
import { TraceTab } from '../../../../components/ai/shared/RightPanel/tabs/TraceTab';

// info 占位 Tab 内容
const PlaceholderText = styled.div`
  font-size: 14px;
  color: var(--muted-foreground);
  line-height: 1.5;
`;

// info Shell 容器
const Container = styled.div`
  height: 100%;
  width: 100%;
`;

export const OperatingFloor = () => {
  // info App AI 面板状态管理
  const { chat, conversationSessions, handleSendMessage } = useAppAiPanel();

  // info 模型选择
  const {
    modelMenuItems,
    selectedModelId,
    isVisionModel,
    handleModelChange: onMenuModelChange,
  } = useModelSelection();

  // info 知识库选择状态管理
  const { selectedBaseIds, setSelectedBaseIds } = useChatKnowledgeBaseScope();

  // info 知识库列表数据（自动请求）
  const [knowledgeListResult] = useAIKnowledgeList();

  // info 知识库选项列表（转换 API 返回数据为 Select 兼容格式）
  const knowledgeBaseOptions = useMemo(() => {
    const list = knowledgeListResult.data?.list;
    if (!list) return [];
    return list.map((kb) => ({ id: kb.id, name: kb.name }));
  }, [knowledgeListResult.data?.list]);

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useMemo(
    () => (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  // info Trace 设置
  const { isTraceEnabled } = useTraceSettings();

  // info 获取会话 traceId 的 API
  const { getSessionTraceId } = useGetSessionTraceId();
  // info 当前会话的真实 traceId（从后端 AgentSessionRuntimeService 获取）
  const [sessionTraceId, setSessionTraceId] = useState<string | null>(null);
  // info ref 守卫：记录上次拉取的会话 ID 和 traceId，避免重复 setState 触发重渲染循环
  const lastFetchedSessionRef = useRef<string | null>(null);
  const lastTraceIdRef = useRef<string | null>(null);

  // info 仅在活跃会话切换时拉取后端真实 traceId（移除 chat.messages.length 依赖，避免死循环）
  useEffect(() => {
    const sessionId = conversationSessions.activeSessionId;

    // info 会话 ID 为空 — 清空 traceId
    if (!sessionId) {
      lastFetchedSessionRef.current = null;
      if (lastTraceIdRef.current !== null) {
        lastTraceIdRef.current = null;
        setSessionTraceId(null);
      }
      return;
    }

    // info 相同会话 ID 不重复拉取（避免 messages.length 变化触发死循环）
    if (lastFetchedSessionRef.current === sessionId) return;
    lastFetchedSessionRef.current = sessionId;

    let cancelled = false;
    getSessionTraceId(sessionId)
      .then((result: AxiosResponse<{ data: { traceId: string | null } }>) => {
        if (cancelled) return;
        const traceId = result?.data?.data?.traceId ?? null;
        // info traceId 未变化时跳过 setState，避免不必要重渲染
        if (lastTraceIdRef.current === traceId) return;
        lastTraceIdRef.current = traceId;
        setSessionTraceId(traceId);
      })
      .catch(() => {
        if (cancelled) return;
        if (lastTraceIdRef.current !== null) {
          lastTraceIdRef.current = null;
          setSessionTraceId(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    conversationSessions.activeSessionId,
    getSessionTraceId,
  ]);

  // info 右侧面板能力列表（useMemo 不依赖 tracePayload，避免 traceId 变化触发整个面板重建）
  // info TraceTab 通过 TraceTabWithPayload 包装，内部独立订阅 sessionTraceId 变化
  const capabilities = useMemo<RightPanelCapability[]>(
    () => [
      {
        id: 'status',
        label: '状态',
        icon: <ThunderboltOutlined />,
        component: (
          <RightPanelContentCard title="运行状态" centered>
            <PlaceholderText>当前会话暂无运行中任务。</PlaceholderText>
          </RightPanelContentCard>
        ),
      },
      {
        id: 'context',
        label: '上下文',
        icon: <FileTextOutlined />,
        component: (
          <RightPanelContentCard title="上下文" centered>
            <PlaceholderText>当前会话未引用文件或上下文资源。</PlaceholderText>
          </RightPanelContentCard>
        ),
      },
      {
        id: 'trace',
        label: 'Trace',
        icon: <BranchesOutlined />,
        component: <TraceTabWithPayload sessionId={conversationSessions.activeSessionId} traceId={sessionTraceId} isTraceEnabled={isTraceEnabled} />,
      },
      {
        id: 'settings',
        label: '设置',
        icon: <SettingOutlined />,
        component: (
          <RightPanelContentCard title="会话设置" centered>
            <PlaceholderText>当前会话使用默认模型参数。</PlaceholderText>
          </RightPanelContentCard>
        ),
      },
    ],
    // info 刻意不依赖 sessionTraceId / tracePayload — TraceTabWithPayload 内部处理变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // info 左侧会话列表面板内容
  const sidebarContent = useMemo(
    () => (
      <ConversationsResourceList
        sessions={conversationSessions.list}
        activeSessionId={conversationSessions.activeSessionId}
        loading={conversationSessions.loading}
        onSelect={conversationSessions.select}
        onNew={conversationSessions.createNew}
        onDelete={conversationSessions.remove}
        onRename={conversationSessions.rename}
        onClearAll={conversationSessions.clearAll}
      />
    ),
    [
      conversationSessions.list,
      conversationSessions.activeSessionId,
      conversationSessions.loading,
      conversationSessions.select,
      conversationSessions.createNew,
      conversationSessions.remove,
      conversationSessions.rename,
      conversationSessions.clearAll,
    ],
  );

  // info 中心聊天区内容
  const centerContent = useMemo(
    () => (
      <UnifiedAiChatPanel
        featureType="app"
        chat={chat}
        shellMode
        conversationSessions={conversationSessions}
        customSendMessage={handleSendMessage}
        modelMenuItems={modelMenuItems}
        selectedModelId={selectedModelId}
        onModelChange={handleModelChange}
        isVisionModel={isVisionModel}
        knowledgeBaseIds={selectedBaseIds}
        knowledgeBaseOptions={knowledgeBaseOptions}
        onKnowledgeBaseIdsChange={setSelectedBaseIds}
      />
    ),
    [
      chat,
      conversationSessions,
      handleSendMessage,
      modelMenuItems,
      selectedModelId,
      handleModelChange,
      isVisionModel,
      selectedBaseIds,
      knowledgeBaseOptions,
      setSelectedBaseIds,
    ],
  );

  return (
    <Container>
      <AiSharedThemeProvider>
        <XProviderWrapper>
          {/* info ChatShell 通过 useContext 直接读取 RightPanelProvider.open 状态
              info ChatShellHeader 点击 togglePanel → Provider.open 变化 → ChatShell 自动响应 */}
          <RightPanelProvider capabilities={capabilities}>
            <ChatShell
              sidebar={sidebarContent}
              center={centerContent}
              rightPane={<RightPanel />}
              storageKeyPrefix="APP_CHAT_SHELL"
            />
          </RightPanelProvider>
        </XProviderWrapper>
      </AiSharedThemeProvider>
    </Container>
  );
};

// info TraceTabWithPayload — 独立组件包装 TraceTab
// info 将 sessionId + traceId 转为 TracePanePayload，作为 useMemo 的替代方案
// info 避免 capabilities 数组因 traceId 变化而重建，从而触发整个右侧面板重渲染
const TraceTabWithPayload: React.FC<{
  sessionId: string | null;
  traceId: string | null;
  isTraceEnabled: boolean;
}> = ({ sessionId, traceId, isTraceEnabled }) => {
  // info 在组件内部计算 payload，仅 TraceTab 重渲染，不波及外层 capabilities
  const payload = useMemo<TracePanePayload | null>(() => {
    if (!isTraceEnabled || !sessionId || !traceId) return null;
    return { topicId: sessionId, traceId };
  }, [isTraceEnabled, sessionId, traceId]);

  return <TraceTab payload={payload} />;
};
