/**
 * Channels 渠道管理页面
 * 使用 styled-components 和 antd Design Token
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ExclamationCircleOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  CopyOutlined,
} from '@ant-design/icons';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { useGatewayStore } from '../../stores/gateway';
import { subscribeHostEvent } from '../../lib/host-events';
import { useGatewayRestart } from '../../apis/gateway';
import { openClawRequest } from '../../lib/openclaw-request';
import { NodeIPCServerUrl } from '../../../../consts/request';
import type { GatewayHealthSummary } from '../../types/gateway';
import {
  CHANNEL_NAMES,
  CHANNEL_META,
  getPrimaryChannels,
  isSupportedChannelType,
  type ChannelType,
} from '../../types/channel';
import { usesPluginManagedQrAccounts } from '../../lib/channel-alias';
import { useMessage } from '../../../../hooks/useMessage';
import { ChannelConfigModal } from '../../components/channels/ChannelConfigModal';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import {
  useChannelAccounts,
  useChannelBinding,
  useChannelClearBinding,
  useChannelDelete,
  useChannelForm,
  type ChannelAccountsResponse,
  type ChannelAccountGroup,
} from '../../apis/channel';
import { useAgentList, type AgentsListResponse } from '../../apis/agent';
import {
  PageContainer,
  ContentWrapper,
  HeaderSection,
  TitleSection,
  PageTitle,
  PageDescription,
  ActionButtonsContainer,
  RefreshButton,
  ListContainer,
  WarningBanner,
  WarningText,
  ErrorBanner,
  ErrorText,
  SectionTitle,
  ConfiguredSection,
  ChannelCard,
  ChannelHeaderRow,
  ChannelInfoContainer,
  ChannelIconContainer,
  ChannelNameContainer,
  ChannelName,
  ChannelTypeRow,
  ChannelTypeText,
  ChannelTypeSeparator,
  StatusRow,
  StatusDot,
  StatusLabel,
  ActionButtons,
  SmallButton,
  IconButton,
  AccountList,
  AccountItem,
  AccountRow,
  AccountInfo,
  AccountName,
  AccountError,
  AccountActions,
  BindLabel,
  SelectBox,
  SupportedGrid,
  SupportedButton,
  SupportedIconContainer,
  SupportedContent,
  SupportedHeaderRow,
  SupportedName,
  PluginBadge,
  SupportedDescription,
  LoadingContainer,
  ChannelList,
  HealthBanner,
  HealthTitleRow,
  HealthTitleText,
  HealthReasonText,
  HealthActionRow,
  HealthButton,
  DiagnosticsPre,
} from './ChannelsStyles';

import telegramIcon from '../../assets/channels/telegram.svg';
import discordIcon from '../../assets/channels/discord.svg';
import whatsappIcon from '../../assets/channels/whatsapp.svg';
import wechatIcon from '../../assets/channels/wechat.svg';
import dingtalkIcon from '../../assets/channels/dingtalk.svg';
import feishuIcon from '../../assets/channels/feishu.svg';
import wecomIcon from '../../assets/channels/wecom.svg';
import qqIcon from '../../assets/channels/qq.svg';

/* 渠道组项（复用 API 层类型） */
type ChannelGroupItem = ChannelAccountGroup;

/* Agent 项 */
interface AgentItem {
  /* Agent ID */
  id: string;
  /* Agent 名称 */
  name: string;
}

/* 删除目标 */
interface DeleteTarget {
  /* 渠道类型 */
  channelType: string;
  /* 账号 ID（可选，不传则删除整个渠道） */
  accountId?: string;
}

/* 移除已删除的目标 */
function removeDeletedTarget(
  groups: ChannelGroupItem[],
  target: DeleteTarget,
): ChannelGroupItem[] {
  if (target.accountId) {
    return groups
      .map((group) => {
        if (group.channelType !== target.channelType) return group;
        return {
          ...group,
          accounts: group.accounts.filter(
            (account) => account.accountId !== target.accountId,
          ),
        };
      })
      .filter((group) => group.accounts.length > 0);
  }

  return groups.filter((group) => group.channelType !== target.channelType);
}

/* 页面数据获取选项 */
type FetchPageDataOptions = {
  /* 是否强制探活运行时状态 */
  probe?: boolean;
  /* 仅读取文件配置视图（跳过运行时 probe），保存/删除后用于快速收敛 */
  configOnly?: boolean;
};

/* 合并并发拉取选项：probe 任一为 true 则探活；configOnly 需全部为 true 才生效 */
function mergeFetchOptions(
  base?: FetchPageDataOptions | null,
  incoming?: FetchPageDataOptions,
): FetchPageDataOptions {
  if (!base) return incoming ?? {};
  if (!incoming) return base;
  return {
    probe: Boolean(base?.probe) || Boolean(incoming?.probe),
    configOnly: Boolean(base?.configOnly) && Boolean(incoming?.configOnly),
  };
}

/* 主页面组件 */
export function Channels() {
  /* 消息提示 */
  const { success, error } = useMessage();
  /* 网关状态 */
  const gatewayStatus = useGatewayStore((state) => state.status);
  /* 上一次网关状态引用 */
  const lastGatewayStateRef = useRef(gatewayStatus.state);

  /* 网关重启（手动触发） */
  const [, gatewayRestartFetch] = useGatewayRestart();
  /* 重启 fetch 函数引用 */
  const gatewayRestartFetchRef = useRef(gatewayRestartFetch);
  gatewayRestartFetchRef.current = gatewayRestartFetch;
  /* 健康摘要（来自 capability snapshot） */
  const [healthSummary, setHealthSummary] = useState<GatewayHealthSummary | null>(null);
  /* 诊断快照原始 JSON（查看/复制用） */
  const [diagnosticsSnapshot, setDiagnosticsSnapshot] = useState<unknown>(null);
  /* 诊断 JSON 文本（供展示/复制） */
  const diagnosticsText = useMemo(
    () =>
      diagnosticsSnapshot === null || typeof diagnosticsSnapshot === 'undefined'
        ? ''
        : JSON.stringify(diagnosticsSnapshot, null, 2),
    [diagnosticsSnapshot],
  );
  /* 是否展示诊断信息 */
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  /* 诊断加载状态 */
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);

  /* 拉取网关完整诊断快照（状态 + 健康 + 能力 + 日志尾部） */
  const fetchHealthSnapshot = useCallback(async (): Promise<unknown> => {
    const snapshot = await openClawRequest<unknown>({
      url: NodeIPCServerUrl.OpenClawDiagnosticsSnapshot,
      method: 'post',
    });
    setDiagnosticsSnapshot(snapshot);
    /* 健康摘要取自快照的 gateway 段（已展开 summary 字段） */
    const gateway = (snapshot as { gateway?: Record<string, unknown> } | undefined)?.gateway;
    const state = (gateway as { state?: string } | undefined)?.state;
    const reasons = (gateway as { reasons?: string[] } | undefined)?.reasons;
    setHealthSummary(
      state
        ? {
            state: state as GatewayHealthSummary['state'],
            reasons: reasons ?? [],
            consecutiveHeartbeatMisses:
              (gateway as { consecutiveHeartbeatMisses?: number } | undefined)
                ?.consecutiveHeartbeatMisses ?? 0,
            lastAliveAt:
              (gateway as { lastAliveAt?: number | null } | undefined)?.lastAliveAt ??
              null,
            lastRpcSuccessAt:
              (gateway as { lastRpcSuccessAt?: number | null } | undefined)
                ?.lastRpcSuccessAt ?? null,
            lastRpcFailureAt:
              (gateway as { lastRpcFailureAt?: number | null } | undefined)
                ?.lastRpcFailureAt ?? null,
            lastRpcFailureMethod:
              (gateway as { lastRpcFailureMethod?: string | null } | undefined)
                ?.lastRpcFailureMethod ?? null,
          }
        : null,
    );
    return snapshot;
  }, []);

  /* 拷贝诊断快照 */
  const handleCopyDiagnostics = useCallback(async () => {
    setDiagnosticsLoading(true);
    try {
      const snapshot = await fetchHealthSnapshot();
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      success('诊断信息已复制');
    } catch (copyError) {
      error(`诊断信息复制失败: ${String(copyError)}`);
    } finally {
      setDiagnosticsLoading(false);
    }
  }, [fetchHealthSnapshot, success, error]);

  /* 切换诊断信息展示 */
  const handleToggleDiagnostics = useCallback(async () => {
    if (showDiagnostics) {
      setShowDiagnostics(false);
      return;
    }
    setDiagnosticsLoading(true);
    try {
      await fetchHealthSnapshot();
    } catch (diagnosticsError) {
      error(`获取诊断信息失败: ${String(diagnosticsError)}`);
      setDiagnosticsLoading(false);
      return;
    } finally {
      setDiagnosticsLoading(false);
    }
    setShowDiagnostics(true);
  }, [showDiagnostics, fetchHealthSnapshot, error]);

  /* 重启网关 */
  const handleRestartGateway = useCallback(async () => {
    try {
      const result = await gatewayRestartFetchRef.current();
      if (result?.data?.success !== true) {
        throw new Error('网关重启失败');
      }
      setDiagnosticsSnapshot(null);
      setShowDiagnostics(false);
      success('网关重启已触发');
      void fetchPageDataRef.current({ probe: true });
    } catch (restartError) {
      error(`网关重启失败: ${String(restartError)}`);
    }
  }, [success, error]);

  /* API hooks：渠道账号列表 */
  const [, fetchChannelAccounts] = useChannelAccounts();
  /* API hooks：Agent 列表 */
  const [, fetchAgentList] = useAgentList();
  /* API hooks：渠道绑定 */
  const [, fetchChannelBinding] = useChannelBinding();
  /* API hooks：渠道清除绑定 */
  const [, fetchChannelClearBinding] = useChannelClearBinding();
  /* API hooks：渠道删除 */
  const [, fetchChannelDelete] = useChannelDelete();
  /* API hooks：渠道表单 */
  const [, fetchChannelForm] = useChannelForm();

  /* 存储 fetch 函数引用，避免 useEffect 依赖问题 */
  const fetchChannelAccountsRef = useRef(fetchChannelAccounts);
  const fetchAgentListRef = useRef(fetchAgentList);
  const fetchChannelBindingRef = useRef(fetchChannelBinding);
  const fetchChannelClearBindingRef = useRef(fetchChannelClearBinding);
  const fetchChannelDeleteRef = useRef(fetchChannelDelete);
  const fetchChannelFormRef = useRef(fetchChannelForm);

  /* 同步更新 ref */
  fetchChannelAccountsRef.current = fetchChannelAccounts;
  fetchAgentListRef.current = fetchAgentList;
  fetchChannelBindingRef.current = fetchChannelBinding;
  fetchChannelClearBindingRef.current = fetchChannelClearBinding;
  fetchChannelDeleteRef.current = fetchChannelDelete;
  fetchChannelFormRef.current = fetchChannelForm;

  /* 加载状态 */
  const [loading, setLoading] = useState(true);
  /* 错误状态 */
  const [errorState, setError] = useState<string | null>(null);
  /* 渠道分组数据 */
  const [channelGroups, setChannelGroups] = useState<ChannelGroupItem[]>([]);
  /* Agent 列表 */
  const [agents, setAgents] = useState<AgentItem[]>([]);
  /* 渠道分组数据 ref（供 fetchPageData 判断是否有数据，避免依赖） */
  const channelGroupsRef = useRef<ChannelGroupItem[]>([]);
  channelGroupsRef.current = channelGroups;
  /* Agent 列表 ref */
  const agentsRef = useRef<AgentItem[]>([]);
  agentsRef.current = agents;
  /* 是否显示配置弹窗 */
  const [showConfigModal, setShowConfigModal] = useState(false);
  /* 选中的渠道类型 */
  const [selectedChannelType, setSelectedChannelType] =
    useState<ChannelType | null>(null);
  /* 选中的账号 ID */
  const [selectedAccountId, setSelectedAccountId] = useState<
    string | undefined
  >(undefined);
  /* 是否允许在弹窗中使用已有配置 */
  const [allowExistingConfigInModal, setAllowExistingConfigInModal] =
    useState(true);
  /* 是否允许在弹窗中编辑账号 ID */
  const [allowEditAccountIdInModal, setAllowEditAccountIdInModal] =
    useState(false);
  /* 弹窗中已有账号 ID 列表 */
  const [existingAccountIdsForModal, setExistingAccountIdsForModal] = useState<
    string[]
  >([]);
  /* 弹窗中初始配置值 */
  const [initialConfigValuesForModal, setInitialConfigValuesForModal] =
    useState<Record<string, string> | undefined>(undefined);
  /* 删除目标 */
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  /* 支持的渠道类型列表 */
  const displayedChannelTypes = getPrimaryChannels();

  /* 页面数据拉取是否进行中（用于并发调用合并） */
  const fetchInFlightRef = useRef(false);
  /* 并发期间的排队选项（合并后待当前请求完成再执行） */
  const queuedFetchOptionsRef = useRef<FetchPageDataOptions | null>(null);
  /* 收敛刷新定时器列表（卸载时清理） */
  const convergenceRefreshTimersRef = useRef<number[]>([]);

  /* 获取页面数据（支持 configOnly/probe 选项；并发调用自动合并选项；有数据时不闪 loading） */
  const fetchPageData = useCallback(
    async (options?: FetchPageDataOptions) => {
      if (fetchInFlightRef.current) {
        queuedFetchOptionsRef.current = mergeFetchOptions(
          queuedFetchOptionsRef.current,
          options,
        );
        return;
      }
      fetchInFlightRef.current = true;
      const probe = options?.probe === true;
      const configOnly = options?.configOnly === true;
      /* 仅首次加载显示 loading（stale-while-revalidate，收敛刷新不闪屏） */
      const hasData =
        channelGroupsRef.current.length > 0 || agentsRef.current.length > 0;
      if (!hasData) {
        setLoading(true);
      }
      setError(null);
      try {
        const [channelsRes, agentsRes] = await Promise.all([
          fetchChannelAccountsRef.current({
            params: { mode: configOnly ? 'config' : 'runtime', probe },
          }) as Promise<{
            data: ChannelAccountsResponse;
          }>,
          fetchAgentListRef.current() as Promise<{ data: AgentsListResponse }>,
        ]);

        const channelsData = channelsRes.data;
        const agentsData = agentsRes.data;

        if (!channelsData.success) {
          throw new Error(channelsData.error || 'Failed to load channels');
        }

        if (!agentsData.success) {
          throw new Error(agentsData.error || 'Failed to load agents');
        }

        setChannelGroups(channelsData.channels || []);
        setAgents(
          (agentsData.agents || []).map((agent) => ({
            id: agent.id,
            name: agent.name,
          })),
        );
      } catch (fetchError) {
        /* 拉取失败保留既有数据，仅记录错误 */
        setError(String(fetchError));
      } finally {
        fetchInFlightRef.current = false;
        setLoading(false);
        const queued = queuedFetchOptionsRef.current;
        if (queued) {
          queuedFetchOptionsRef.current = null;
          void fetchPageData(queued);
        }
      }
    },
    [],
  );

  /* 存储刷新函数引用，避免 useEffect 依赖 useCallback */
  const fetchPageDataRef = useRef(fetchPageData);
  fetchPageDataRef.current = fetchPageData;

  /* 清除收敛刷新定时器 */
  const clearConvergenceRefreshTimers = useCallback(() => {
    convergenceRefreshTimersRef.current.forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    convergenceRefreshTimersRef.current = [];
  }, []);

  /* 调度渐进收敛刷新：保存/删除后先以文件配置视图快速收敛，再逐步探活运行时状态 */
  const scheduleConvergenceRefresh = useCallback(() => {
    clearConvergenceRefreshTimers();
    /* 渠道适配器在网关重启后需要时间重连，前几轮强制探活，后续轮次降低负载 */
    [
      { delay: 1200, probe: true },
      { delay: 2600, probe: false },
      { delay: 4500, probe: false },
      { delay: 7000, probe: false },
      { delay: 10500, probe: false },
    ].forEach(({ delay, probe }) => {
      const timerId = window.setTimeout(() => {
        void fetchPageDataRef.current({ probe });
      }, delay);
      convergenceRefreshTimersRef.current.push(timerId);
    });
  }, [clearConvergenceRefreshTimers]);

  /* 收敛刷新函数引用（供 useEffect 使用，避免依赖 useCallback） */
  const scheduleConvergenceRefreshRef = useRef(scheduleConvergenceRefresh);
  scheduleConvergenceRefreshRef.current = scheduleConvergenceRefresh;

  /* 初始化数据：先读文件配置视图快速展示，再拉取运行时状态覆盖 */
  useEffect(() => {
    void fetchPageDataRef.current({ configOnly: true });
    void fetchPageDataRef.current();
  }, []);

  /* 卸载时清理收敛刷新定时器 */
  useEffect(() => {
    return () => {
      convergenceRefreshTimersRef.current.forEach((timerId) => {
        window.clearTimeout(timerId);
      });
      convergenceRefreshTimersRef.current = [];
    };
  }, []);

  /* 订阅渠道状态变化（2s 节流，避免 AI 任务期间高频刷新） */
  useEffect(() => {
    let throttleTimer: ReturnType<typeof setTimeout> | null = null;
    let pending = false;

    const unsubscribe = subscribeHostEvent('gateway:channel-status', () => {
      if (throttleTimer) {
        pending = true;
        return;
      }
      void fetchPageDataRef.current();
      throttleTimer = setTimeout(() => {
        throttleTimer = null;
        if (pending) {
          pending = false;
          void fetchPageDataRef.current();
        }
      }, 2000);
    });
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
      if (throttleTimer) {
        clearTimeout(throttleTimer);
      }
    };
  }, []);

  /* 网关状态变化时刷新数据（运行后触发收敛刷新） */
  useEffect(() => {
    const previousGatewayState = lastGatewayStateRef.current;
    lastGatewayStateRef.current = gatewayStatus.state;

    if (
      previousGatewayState !== 'running' &&
      gatewayStatus.state === 'running'
    ) {
      void fetchPageDataRef.current();
      scheduleConvergenceRefreshRef.current();
    }
  }, [gatewayStatus.state]);

  /* 网关运行期间自动拉取健康快照（用于健康横幅展示） */
  useEffect(() => {
    if (gatewayStatus.state === 'running') {
      void fetchHealthSnapshot().catch(() => {});
    }
  }, [gatewayStatus.state, fetchHealthSnapshot]);

  /* 仅展示受支持的渠道（过滤后端可能返回的废弃渠道） */
  const visibleChannelGroups = useMemo(
    () =>
      channelGroups.filter(
        (group): group is ChannelGroupItem & { channelType: ChannelType } =>
          isSupportedChannelType(group.channelType),
      ),
    [channelGroups],
  );

  /* 已配置的渠道类型 */
  const configuredTypes = useMemo(
    () => visibleChannelGroups.map((group) => group.channelType),
    [visibleChannelGroups],
  );

  /* 按类型分组 */
  const groupedByType = useMemo(() => {
    return Object.fromEntries(
      visibleChannelGroups.map((group) => [group.channelType, group]),
    );
  }, [visibleChannelGroups]);

  /* 已配置的渠道组（仅支持类型，废弃渠道不再合并展示） */
  const configuredGroups = useMemo(() => {
    return displayedChannelTypes
      .map((type) => groupedByType[type])
      .filter(
        (group): group is ChannelGroupItem & { channelType: ChannelType } =>
          Boolean(group),
      );
  }, [displayedChannelTypes, groupedByType]);

  /* 未支持的渠道组 */
  const unsupportedGroups = displayedChannelTypes.filter(
    (type) => !configuredTypes.includes(type),
  );

  /* 刷新数据（强制探活运行时状态） */
  const handleRefresh = useCallback(() => {
    void fetchPageDataRef.current({ probe: true });
  }, []);

  /* 绑定 Agent */
  const handleBindAgent = useCallback(
    async (channelType: string, accountId: string, agentId: string) => {
      try {
        if (!agentId) {
          await fetchChannelClearBindingRef.current({
            data: { channelType, accountId },
          });
        } else {
          await fetchChannelBindingRef.current({
            data: { agentId, channelType, accountId },
          });
        }
        await fetchPageDataRef.current();
        success('绑定已更新');
      } catch (bindError) {
        error(`配置失败: ${String(bindError)}`);
      }
    },
    [success, error],
  );

  /* 删除渠道/账号（乐观更新：先移除 UI，失败后重新拉取恢复） */
  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;

    /* 关闭弹窗并先移除列表项，等待后端协调配置投递 */
    setDeleteTarget(null);
    setChannelGroups((prev) => removeDeletedTarget(prev, target));

    try {
      await fetchChannelDeleteRef.current({
        data: {
          channelType: target.channelType,
          accountId: target.accountId,
        },
      });
      success(target.accountId ? '账号已删除' : '渠道已删除');
      window.setTimeout(() => {
        void fetchPageDataRef.current();
      }, 1200);
    } catch (deleteError) {
      error(`配置失败: ${String(deleteError)}`);
      /* 失败后重新拉取文件视图，恢复实际状态 */
      void fetchPageDataRef.current({ configOnly: true });
    }
  }, [deleteTarget, success, error]);

  /* 状态标签映射 */
  const statusLabel = useCallback(
    (status: ChannelGroupItem['status']) => {
      const map: Record<string, string> = {
        connected: '已连接',
        connecting: '连接中',
        degraded: '降级',
        disconnected: '已断开',
        error: '错误',
      };
      return map[status] || status;
    },
    [],
  );

  /* 创建新的账号 ID */
  const createNewAccountId = (
    channelType: string,
    existingAccounts: string[],
  ): string => {
    let nextAccountId = `${channelType}-${crypto.randomUUID().slice(0, 8)}`;
    while (existingAccounts.includes(nextAccountId)) {
      nextAccountId = `${channelType}-${crypto.randomUUID().slice(0, 8)}`;
    }
    return nextAccountId;
  };

  /* 加载状态 */
  if (loading) {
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
            <PageTitle>渠道</PageTitle>
            <PageDescription>配置消息推送渠道</PageDescription>
          </TitleSection>
          <ActionButtonsContainer>
            <RefreshButton
              onClick={handleRefresh}
              $disabled={gatewayStatus.state !== 'running'}
              disabled={gatewayStatus.state !== 'running'}
            >
              <ReloadOutlined style={{ fontSize: 14 }} />
              刷新
            </RefreshButton>
          </ActionButtonsContainer>
        </HeaderSection>

        {/* 列表区域 */}
        <ListContainer>
          {/* 网关未运行警告 */}
          {gatewayStatus.state !== 'running' && (
            <WarningBanner>
              <ExclamationCircleOutlined
                style={{ fontSize: 20, color: '#fbbf24' }}
              />
              <WarningText>网关未运行，渠道功能不可用</WarningText>
            </WarningBanner>
          )}

          {/* 网关健康警示（运行中但非健康） */}
          {gatewayStatus.state === 'running' && healthSummary && healthSummary.state !== 'healthy' && (
            <HealthBanner>
              <HealthTitleRow>
                <ExclamationCircleOutlined
                  style={{ fontSize: 18, color: 'hsl(var(--destructive))' }}
                />
                <HealthTitleText>
                  网关状态异常（{healthSummary.state}）
                </HealthTitleText>
              </HealthTitleRow>
              {healthSummary.reasons.length > 0 && (
                <HealthReasonText>{healthSummary.reasons.join('；')}</HealthReasonText>
              )}
              <HealthActionRow>
                <HealthButton
                  $variant="primary"
                  onClick={() => {
                    void handleRestartGateway();
                  }}
                >
                  <ReloadOutlined style={{ fontSize: 13 }} />
                  重启网关
                </HealthButton>
                <HealthButton
                  onClick={() => {
                    void handleToggleDiagnostics();
                  }}
                  disabled={diagnosticsLoading}
                >
                  {showDiagnostics ? '隐藏诊断' : '查看诊断'}
                </HealthButton>
                <HealthButton
                  onClick={() => {
                    void handleCopyDiagnostics();
                  }}
                  disabled={diagnosticsLoading}
                >
                  <CopyOutlined style={{ fontSize: 13 }} />
                  复制诊断
                </HealthButton>
              </HealthActionRow>
              {showDiagnostics && diagnosticsText && (
                <DiagnosticsPre>{diagnosticsText}</DiagnosticsPre>
              )}
            </HealthBanner>
          )}

          {/* 错误提示 */}
          {errorState && (
            <ErrorBanner>
              <ExclamationCircleOutlined
                style={{ fontSize: 20, color: 'hsl(var(--destructive))' }}
              />
              <ErrorText>{errorState}</ErrorText>
            </ErrorBanner>
          )}

          {/* 已配置渠道 */}
          {configuredGroups.length > 0 && (
            <ConfiguredSection>
              <SectionTitle>已配置渠道</SectionTitle>
              <ChannelList>
                {configuredGroups.map((group) => (
                  <ChannelCard key={group.channelType}>
                    <ChannelHeaderRow>
                      <ChannelInfoContainer>
                        <ChannelIconContainer>
                          <ChannelLogo
                            type={group.channelType as ChannelType}
                          />
                        </ChannelIconContainer>
                        <ChannelNameContainer>
                          <ChannelName>
                            {CHANNEL_NAMES[group.channelType as ChannelType] ||
                              group.channelType}
                          </ChannelName>
                          <ChannelTypeRow>
                            <ChannelTypeText>{group.channelType}</ChannelTypeText>
                            <ChannelTypeSeparator />
                            <StatusRow>
                              <StatusDot $status={group.status} />
                              <StatusLabel>{statusLabel(group.status)}</StatusLabel>
                            </StatusRow>
                          </ChannelTypeRow>
                        </ChannelNameContainer>
                      </ChannelInfoContainer>

                      <ActionButtons>
                        <SmallButton
                          onClick={() => {
                            const shouldUseGeneratedAccountId =
                              !usesPluginManagedQrAccounts(group.channelType);
                            const nextAccountId = shouldUseGeneratedAccountId
                              ? createNewAccountId(
                                  group.channelType,
                                  group.accounts.map((item) => item.accountId),
                                )
                              : undefined;
                            setSelectedChannelType(
                              group.channelType as ChannelType,
                            );
                            setSelectedAccountId(nextAccountId);
                            setAllowExistingConfigInModal(false);
                            setAllowEditAccountIdInModal(
                              shouldUseGeneratedAccountId,
                            );
                            setExistingAccountIdsForModal(
                              group.accounts.map((item) => item.accountId),
                            );
                            setInitialConfigValuesForModal(undefined);
                            setShowConfigModal(true);
                          }}
                        >
                          <PlusOutlined style={{ fontSize: 14 }} />
                          添加账号
                        </SmallButton>
                        <IconButton
                          onClick={() =>
                            setDeleteTarget({ channelType: group.channelType })
                          }
                          title="删除渠道"
                          $variant="danger"
                        >
                          <DeleteOutlined style={{ fontSize: 16 }} />
                        </IconButton>
                      </ActionButtons>
                    </ChannelHeaderRow>

                    {/* 账号列表 */}
                    <AccountList>
                      {group.accounts.map((account) => {
                        const displayName =
                          account.accountId === 'default' &&
                          account.name === account.accountId
                            ? '主账号'
                            : account.name;
                        return (
                          <AccountItem
                            key={`${group.channelType}-${account.accountId}`}
                          >
                            <AccountRow>
                              <AccountInfo>
                                <AccountName>{displayName}</AccountName>
                                {account.lastError && (
                                  <AccountError>
                                    {account.lastError}
                                  </AccountError>
                                )}
                              </AccountInfo>

                              <AccountActions>
                                <BindLabel>绑定 Agent</BindLabel>
                                <SelectBox
                                  value={account.agentId || ''}
                                  onChange={(event) => {
                                    void handleBindAgent(
                                      group.channelType,
                                      account.accountId,
                                      event.target.value,
                                    );
                                  }}
                                >
                                  <option value="">未分配</option>
                                  {agents.map((agent) => (
                                    <option key={agent.id} value={agent.id}>
                                      {agent.name}
                                    </option>
                                  ))}
                                </SelectBox>
                                <SmallButton
                                  onClick={() => {
                                    void (async () => {
                                      try {
                                        const result =
                                          await fetchChannelFormRef.current({
                                            data: {
                                              channelType: group.channelType,
                                              accountId: account.accountId,
                                            },
                                          });
                                        const formData = result.data;
                                        setInitialConfigValuesForModal(
                                          formData.success
                                            ? formData.values || {}
                                            : undefined,
                                        );
                                      } catch {
                                        setInitialConfigValuesForModal(
                                          undefined,
                                        );
                                      }
                                      setSelectedChannelType(
                                        group.channelType as ChannelType,
                                      );
                                      setSelectedAccountId(account.accountId);
                                      setAllowExistingConfigInModal(true);
                                      setAllowEditAccountIdInModal(false);
                                      setExistingAccountIdsForModal([]);
                                      setShowConfigModal(true);
                                    })();
                                  }}
                                >
                                  编辑
                                </SmallButton>
                                <IconButton
                                  onClick={() =>
                                    setDeleteTarget({
                                      channelType: group.channelType,
                                      accountId: account.accountId,
                                    })
                                  }
                                  title="删除账号"
                                  $variant="danger"
                                >
                                  <DeleteOutlined style={{ fontSize: 16 }} />
                                </IconButton>
                              </AccountActions>
                            </AccountRow>
                          </AccountItem>
                        );
                      })}
                    </AccountList>
                  </ChannelCard>
                ))}
              </ChannelList>
            </ConfiguredSection>
          )}

          {/* 支持的渠道 */}
          <div>
            <SectionTitle>支持的渠道</SectionTitle>
            <SupportedGrid>
              {unsupportedGroups.map((type) => {
                const meta = CHANNEL_META[type];
                return (
                  <SupportedButton
                    key={type}
                    onClick={() => {
                      setSelectedChannelType(type);
                      setSelectedAccountId(undefined);
                      setAllowExistingConfigInModal(true);
                      setAllowEditAccountIdInModal(false);
                      setExistingAccountIdsForModal([]);
                      setInitialConfigValuesForModal(undefined);
                      setShowConfigModal(true);
                    }}
                  >
                    <SupportedIconContainer>
                      <ChannelLogo type={type} />
                    </SupportedIconContainer>
                    <SupportedContent>
                      <SupportedHeaderRow>
                        <SupportedName>{meta.name}</SupportedName>
                        {meta.isPlugin && <PluginBadge>插件</PluginBadge>}
                      </SupportedHeaderRow>
                      <SupportedDescription>
                        {meta.description}
                      </SupportedDescription>
                    </SupportedContent>
                  </SupportedButton>
                );
              })}
            </SupportedGrid>
          </div>
        </ListContainer>
      </ContentWrapper>

      {/* 渠道配置弹窗 */}
      <ChannelConfigModal
        open={showConfigModal}
        initialSelectedType={selectedChannelType}
        accountId={selectedAccountId}
        configuredTypes={configuredTypes}
        allowExistingConfig={allowExistingConfigInModal}
        allowEditAccountId={allowEditAccountIdInModal}
        existingAccountIds={existingAccountIdsForModal}
        initialConfigValues={initialConfigValuesForModal}
        showChannelName={false}
        onClose={() => {
          setShowConfigModal(false);
          setSelectedChannelType(null);
          setSelectedAccountId(undefined);
          setAllowExistingConfigInModal(true);
          setAllowEditAccountIdInModal(false);
          setExistingAccountIdsForModal([]);
          setInitialConfigValuesForModal(undefined);
        }}
        onChannelSaved={async () => {
          /* 网关可能仍在为插件激活重启，先读已提交的文件配置视图，
           * 再由收敛循环异步刷新运行时状态 */
          await fetchPageDataRef.current({ configOnly: true });
          scheduleConvergenceRefreshRef.current();
          setShowConfigModal(false);
          setSelectedChannelType(null);
          setSelectedAccountId(undefined);
          setAllowExistingConfigInModal(true);
          setAllowEditAccountIdInModal(false);
          setExistingAccountIdsForModal([]);
          setInitialConfigValuesForModal(undefined);
        }}
      />

      {/* 删除确认弹窗 */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="确认删除"
        message={
          deleteTarget?.accountId
            ? '确定要删除这个账号吗？'
            : '确定要删除这个渠道吗？所有账号配置都将被删除。'
        }
        confirmLabel="删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          void handleDelete();
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </PageContainer>
  );
}

/* 渠道 Logo 组件 */
function ChannelLogo({ type }: { type: ChannelType }) {
  switch (type) {
    case 'telegram':
      return (
        <img
          src={telegramIcon}
          alt="Telegram"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'discord':
      return (
        <img
          src={discordIcon}
          alt="Discord"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'whatsapp':
      return (
        <img
          src={whatsappIcon}
          alt="WhatsApp"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'wechat':
      return (
        <img
          src={wechatIcon}
          alt="WeChat"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'dingtalk':
      return (
        <img
          src={dingtalkIcon}
          alt="DingTalk"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'feishu':
      return (
        <img
          src={feishuIcon}
          alt="Feishu"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'wecom':
      return (
        <img
          src={wecomIcon}
          alt="WeCom"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    case 'qqbot':
      return (
        <img
          src={qqIcon}
          alt="QQ"
          style={{
            width: 22,
            height: 22,
            filter: 'var(--channel-icon-filter, none)',
          }}
        />
      );
    default:
      /* 受支持渠道已在以上 case 穷尽，此处兜底展示通用图标 */
      return <span style={{ fontSize: 22 }}>💬</span>;
  }
}

export default Channels;
