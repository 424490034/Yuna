/**
 * Agents 智能体管理页面
 * 使用 styled-components 和 antd Design Token
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExclamationCircleOutlined,
  RobotOutlined,
  CheckOutlined,
  PlusOutlined,
  ReloadOutlined,
  SettingOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { useAgentsStore } from '../../stores/agents';
import { useGatewayStore } from '../../stores/gateway';
import { useProviderSnapshot } from '../../hooks/useProviderSnapshot';
import { useAgentList, useAgentCreate, useAgentDelete } from '../../apis/agent';
import {
  useChannelAccounts,
  type ChannelAccountGroup,
} from '../../apis/channel';
import { subscribeHostEvent } from '../../lib/host-events';
import { CHANNEL_NAMES, type ChannelType } from '../../types/channel';
import type { AgentSummary } from '../../types/agent';
import { useMessage } from '../../../../hooks/useMessage';
import { AddAgentModal, AgentSettingsDrawer } from './components';
import {
  PageContainer,
  ContentWrapper,
  HeaderSection,
  TitleSection,
  PageTitle,
  PageDescription,
  ActionButtonsContainer,
  RefreshButton,
  AddButton,
  AgentListContainer,
  WarningBanner,
  WarningText,
  ErrorBanner,
  ErrorText,
  AgentList,
  AgentCardContainer,
  AgentAvatarContainer,
  AgentContent,
  AgentHeaderRow,
  AgentNameContainer,
  AgentName,
  DefaultBadge,
  ActionButtons,
  IconButton,
  AgentInfoRow,
  LoadingContainer,
} from './AgentsStyles';

/* 渠道组项（复用 API 层类型） */
type ChannelGroupItem = ChannelAccountGroup;

/* 主页面组件 */
export function Agents() {
  const { success, error: showError } = useMessage();
  const gatewayStatus = useGatewayStore((state) => state.status);
  const { refreshSnapshot: refreshProviderSnapshot } = useProviderSnapshot();
  const lastGatewayStateRef = useRef(gatewayStatus.state);

  /* Store 状态和 setter */
  const agents = useAgentsStore((s) => s.agents);
  /* 错误信息 */
  const agentsError = useAgentsStore((s) => s.error);
  const setAgentsSnapshot = useAgentsStore((s) => s.setAgentsSnapshot);
  const setLoading = useAgentsStore((s) => s.setLoading);
  const setError = useAgentsStore((s) => s.setError);
  const removeAgent = useAgentsStore((s) => s.removeAgent);

  /* API hooks */
  const [
    {
      data: agentsListData,
      loading: agentsListLoading,
      error: agentsListError,
    },
    refetchAgents,
  ] = useAgentList();
  const [, createAgentRefetch] = useAgentCreate();
  const [, deleteAgentRefetch] = useAgentDelete();

  /* 渠道账号列表请求hook（手动触发） */
  const [, channelAccountsFetch] = useChannelAccounts();
  /* 存储fetch函数引用 */
  const channelAccountsFetchRef = useRef(channelAccountsFetch);
  channelAccountsFetchRef.current = channelAccountsFetch;

  const [channelGroups, setChannelGroups] = useState<ChannelGroupItem[]>([]);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [agentToDelete, setAgentToDelete] = useState<AgentSummary | null>(null);

  /* Agent 列表加载状态同步到 store */
  useEffect(() => {
    setLoading(agentsListLoading);
  }, [agentsListLoading, setLoading]);

  /* 从错误对象中提取可读的错误消息 */
  const extractErrorMessage = useCallback((err: unknown): string => {
    if (err instanceof Error) return err.message;
    if (typeof err === 'object' && err !== null && 'message' in err) {
      return String((err as { message: unknown }).message);
    }
    return String(err);
  }, []);

  /* Agent 列表错误同步到 store */
  useEffect(() => {
    if (agentsListError) {
      setError(extractErrorMessage(agentsListError));
    }
  }, [agentsListError, setError, extractErrorMessage]);

  /* Agent 列表数据同步到 store */
  useEffect(() => {
    if (agentsListData && agentsListData.success !== false) {
      setAgentsSnapshot(agentsListData);
    }
  }, [agentsListData, setAgentsSnapshot]);

  /* fetch 函数的 ref，避免 useEffect 依赖 useCallback 函数 */
  const refetchAgentsRef = useRef(refetchAgents);
  refetchAgentsRef.current = refetchAgents;
  const refreshProviderSnapshotRef = useRef(refreshProviderSnapshot);
  refreshProviderSnapshotRef.current = refreshProviderSnapshot;

  /* 获取渠道账号列表 */
  const fetchChannelAccounts = useCallback(async () => {
    try {
      const response = await channelAccountsFetchRef.current();
      const responseData = response.data;
      setChannelGroups(responseData.channels || []);
    } catch {
      setChannelGroups([]);
    }
  }, []);
  const fetchChannelAccountsRef = useRef(fetchChannelAccounts);
  fetchChannelAccountsRef.current = fetchChannelAccounts;

  /* 初始化数据（仅挂载时执行一次） */
  useEffect(() => {
    void Promise.all([
      refetchAgentsRef.current(),
      fetchChannelAccountsRef.current(),
      refreshProviderSnapshotRef.current(),
    ]);
  }, []);

  /* 订阅渠道状态变化（仅挂载时执行一次） */
  useEffect(() => {
    const unsubscribe = subscribeHostEvent('gateway:channel-status', () => {
      void fetchChannelAccountsRef.current();
    });
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  /* 网关状态变化时刷新渠道账号 */
  useEffect(() => {
    const previousGatewayState = lastGatewayStateRef.current;
    lastGatewayStateRef.current = gatewayStatus.state;

    if (
      previousGatewayState !== 'running' &&
      gatewayStatus.state === 'running'
    ) {
      void fetchChannelAccountsRef.current();
    }
  }, [gatewayStatus.state]);

  /* 当前选中的 Agent */
  const activeAgent = useMemo(
    () => agents.find((agent) => agent.id === activeAgentId) ?? null,
    [activeAgentId, agents],
  );

  /* 刷新数据 */
  const handleRefresh = useCallback(() => {
    void Promise.all([refetchAgents(), fetchChannelAccounts()]);
  }, [refetchAgents, fetchChannelAccounts]);

  /* 创建 Agent */
  const handleCreateAgent = useCallback(
    async (
      name: string,
      options?: {
        inheritWorkspace?: boolean;
      },
    ) => {
      try {
        const response = await createAgentRefetch({
          data: {
            name,
            inheritWorkspace: options?.inheritWorkspace,
          },
        });
        const responseData = response.data;
        if (responseData.success === false) {
          throw new Error(responseData.error || '创建 Agent 失败');
        }
        if (responseData.agents) {
          setAgentsSnapshot(responseData);
        }
        setShowAddDialog(false);
        success('Agent 已创建');
      } catch (err) {
        showError(`创建失败: ${String(err)}`);
      }
    },
    [createAgentRefetch, setAgentsSnapshot, success, showError],
  );

  /* 删除 Agent */
  const handleDeleteAgent = useCallback(
    async (agentId: string) => {
      try {
        const response = await deleteAgentRefetch({
          data: { agentId },
        });
        const responseData = response.data;
        if (responseData.success === false) {
          throw new Error(responseData.error || '删除 Agent 失败');
        }
        removeAgent(agentId);
        if (activeAgentId === agentId) {
          setActiveAgentId(null);
        }
        setAgentToDelete(null);
        success('Agent 已删除');
      } catch (err) {
        showError(`删除失败: ${String(err)}`);
      }
    },
    [deleteAgentRefetch, removeAgent, activeAgentId, success, showError],
  );

  /* 加载状态 */
  if (agentsListLoading && agents.length === 0) {
    return (
      <LoadingContainer>
        <LoadingSpinner size="lg" />
      </LoadingContainer>
    );
  }

  return (
    <PageContainer>
      <ContentWrapper>
        {/* 头部区域 */}
        <HeaderSection>
          <TitleSection>
            <PageTitle>Agent</PageTitle>
            <PageDescription>管理你的 AI 助手</PageDescription>
          </TitleSection>
          <ActionButtonsContainer>
            <RefreshButton onClick={handleRefresh}>
              <ReloadOutlined style={{ fontSize: 14 }} />
              刷新
            </RefreshButton>
            <AddButton onClick={() => setShowAddDialog(true)}>
              <PlusOutlined style={{ fontSize: 14 }} />
              添加 Agent
            </AddButton>
          </ActionButtonsContainer>
        </HeaderSection>

        {/* Agent 列表 */}
        <AgentListContainer>
          {/* 网关未运行警告 */}
          {gatewayStatus.state !== 'running' && (
            <WarningBanner>
              <ExclamationCircleOutlined
                style={{ fontSize: 20, color: '#fbbf24' }}
              />
              <WarningText>网关未运行，Agent 功能不可用</WarningText>
            </WarningBanner>
          )}

          {/* 错误提示 */}
          {agentsError && (
            <ErrorBanner>
              <ExclamationCircleOutlined
                style={{ fontSize: 20, color: 'hsl(var(--destructive))' }}
              />
              <ErrorText>{agentsError}</ErrorText>
            </ErrorBanner>
          )}

          {/* Agent 列表 */}
          <AgentList>
            {agents.map((agent, index) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                channelGroups={channelGroups}
                onOpenSettings={() => setActiveAgentId(agent.id)}
                onDelete={() => setAgentToDelete(agent)}
                index={index}
              />
            ))}
          </AgentList>
        </AgentListContainer>
      </ContentWrapper>

      {/* 添加 Agent 弹窗 */}
      <AddAgentModal
        open={showAddDialog}
        onClose={() => setShowAddDialog(false)}
        onCreate={handleCreateAgent}
      />

      {/* Agent 设置抽屉 */}
      <AgentSettingsDrawer
        open={!!activeAgent}
        agent={activeAgent}
        channelGroups={channelGroups}
        allAgents={agents}
        onClose={() => setActiveAgentId(null)}
      />

      {/* 删除确认弹窗 */}
      <ConfirmDialog
        open={!!agentToDelete}
        title="确认删除"
        message={
          agentToDelete
            ? `确定要删除 Agent "${agentToDelete.name}" 吗？此操作无法撤销。`
            : ''
        }
        confirmLabel="删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (!agentToDelete) return;
          void handleDeleteAgent(agentToDelete.id);
        }}
        onCancel={() => setAgentToDelete(null)}
      />
    </PageContainer>
  );
}

/* Agent 卡片组件 */
function AgentCard({
  agent,
  channelGroups,
  onOpenSettings,
  onDelete,
  index,
}: {
  agent: AgentSummary;
  channelGroups: ChannelGroupItem[];
  onOpenSettings: () => void;
  onDelete: () => void;
  index: number;
}) {
  /* 获取绑定的渠道账号 */
  const boundChannelAccounts = channelGroups.flatMap((group) =>
    group.accounts
      .filter((account) => account.agentId === agent.id)
      .map((account) => {
        const channelName =
          CHANNEL_NAMES[group.channelType as ChannelType] || group.channelType;
        const accountLabel =
          account.accountId === 'default'
            ? '主账号'
            : account.name || account.accountId;
        return `${channelName} · ${accountLabel}`;
      }),
  );
  const channelsText =
    boundChannelAccounts.length > 0 ? boundChannelAccounts.join(', ') : '无';

  return (
    <AgentCardContainer $isDefault={agent.isDefault} $index={index}>
      {/* Agent 头像 */}
      <AgentAvatarContainer>
        <RobotOutlined style={{ fontSize: 22 }} />
      </AgentAvatarContainer>

      {/* Agent 内容 */}
      <AgentContent>
        <AgentHeaderRow>
          <AgentNameContainer>
            <AgentName>{agent.name}</AgentName>
            {agent.isDefault && (
              <DefaultBadge>
                <CheckOutlined style={{ fontSize: 12 }} />
                默认
              </DefaultBadge>
            )}
          </AgentNameContainer>

          {/* 操作按钮 */}
          <ActionButtons>
            {!agent.isDefault && (
              <IconButton
                onClick={onDelete}
                title="删除 Agent"
                $variant="danger"
              >
                <DeleteOutlined style={{ fontSize: 16 }} />
              </IconButton>
            )}
            <IconButton onClick={onOpenSettings} title="设置">
              <SettingOutlined style={{ fontSize: 16 }} />
            </IconButton>
          </ActionButtons>
        </AgentHeaderRow>

        {/* Agent 信息 */}
        <AgentInfoRow>
          模型: {agent.modelDisplay}
          {agent.inheritedModel ? ' (继承)' : ''}
        </AgentInfoRow>
        <AgentInfoRow>渠道: {channelsText}</AgentInfoRow>
      </AgentContent>
    </AgentCardContainer>
  );
}

/* 确认弹窗组件（简化版） */
function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  variant,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  variant?: 'destructive';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
      }}
    >
      <div
        style={{
          backgroundColor: 'hsl(var(--card))',
          borderRadius: '0.75rem',
          padding: '1.5rem',
          maxWidth: '24rem',
          width: '100%',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        }}
      >
        <h3
          style={{
            fontSize: '1.125rem',
            fontWeight: 600,
            marginBottom: '0.5rem',
            color: 'hsl(var(--foreground))',
          }}
        >
          {title}
        </h3>
        <p
          style={{
            fontSize: '0.875rem',
            color: 'hsl(var(--muted-foreground))',
            marginBottom: '1.5rem',
          }}
        >
          {message}
        </p>
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '0.75rem',
          }}
        >
          <button
            onClick={onCancel}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '0.375rem',
              border: '1px solid hsl(var(--border))',
              background: 'transparent',
              color: 'hsl(var(--foreground))',
              cursor: 'pointer',
              fontSize: '0.875rem',
            }}
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '0.375rem',
              border: 'none',
              background:
                variant === 'destructive'
                  ? 'hsl(var(--destructive))'
                  : 'hsl(var(--primary))',
              color:
                variant === 'destructive'
                  ? 'hsl(var(--destructive-foreground))'
                  : 'hsl(var(--primary-foreground))',
              cursor: 'pointer',
              fontSize: '0.875rem',
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
