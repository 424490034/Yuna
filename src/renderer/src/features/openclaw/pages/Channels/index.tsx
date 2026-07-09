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
} from '@ant-design/icons';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { useGatewayStore } from '../../stores/gateway';
import { subscribeHostEvent } from '../../lib/host-events';
import {
  CHANNEL_NAMES,
  CHANNEL_META,
  getPrimaryChannels,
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

/* 主页面组件 */
export function Channels() {
  /* 消息提示 */
  const { success, error } = useMessage();
  /* 网关状态 */
  const gatewayStatus = useGatewayStore((state) => state.status);
  /* 上一次网关状态引用 */
  const lastGatewayStateRef = useRef(gatewayStatus.state);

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

  /* 获取页面数据 */
  const fetchPageData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [channelsRes, agentsRes] = await Promise.all([
        fetchChannelAccountsRef.current() as Promise<{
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
      setError(String(fetchError));
    } finally {
      setLoading(false);
    }
  }, []);

  /* 存储刷新函数引用，避免 useEffect 依赖 useCallback */
  const fetchPageDataRef = useRef(fetchPageData);
  fetchPageDataRef.current = fetchPageData;

  /* 初始化数据 */
  useEffect(() => {
    void fetchPageDataRef.current();
  }, []);

  /* 订阅渠道状态变化 */
  useEffect(() => {
    const unsubscribe = subscribeHostEvent('gateway:channel-status', () => {
      void fetchPageDataRef.current();
    });
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  /* 网关状态变化时刷新数据 */
  useEffect(() => {
    const previousGatewayState = lastGatewayStateRef.current;
    lastGatewayStateRef.current = gatewayStatus.state;

    if (
      previousGatewayState !== 'running' &&
      gatewayStatus.state === 'running'
    ) {
      void fetchPageDataRef.current();
    }
  }, [gatewayStatus.state]);

  /* 已配置的渠道类型 */
  const configuredTypes = useMemo(
    () => channelGroups.map((group) => group.channelType),
    [channelGroups],
  );

  /* 按类型分组 */
  const groupedByType = useMemo(() => {
    return Object.fromEntries(
      channelGroups.map((group) => [group.channelType, group]),
    );
  }, [channelGroups]);

  /* 已配置的渠道组 */
  const configuredGroups = useMemo(() => {
    const known = displayedChannelTypes
      .map((type) => groupedByType[type])
      .filter((group): group is ChannelGroupItem => Boolean(group));
    const unknown = channelGroups.filter(
      (group) =>
        !displayedChannelTypes.includes(group.channelType as ChannelType),
    );
    return [...known, ...unknown];
  }, [channelGroups, displayedChannelTypes, groupedByType]);

  /* 未支持的渠道组 */
  const unsupportedGroups = displayedChannelTypes.filter(
    (type) => !configuredTypes.includes(type),
  );

  /* 刷新数据 */
  const handleRefresh = useCallback(() => {
    void fetchPageDataRef.current();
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

  /* 删除渠道/账号 */
  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await fetchChannelDeleteRef.current({
        data: {
          channelType: deleteTarget.channelType,
          accountId: deleteTarget.accountId,
        },
      });
      setChannelGroups((prev) => removeDeletedTarget(prev, deleteTarget));
      success(deleteTarget.accountId ? '账号已删除' : '渠道已删除');
      window.setTimeout(() => {
        void fetchPageDataRef.current();
      }, 1200);
    } catch (deleteError) {
      error(`配置失败: ${String(deleteError)}`);
    } finally {
      setDeleteTarget(null);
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
          await fetchPageDataRef.current();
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
      return (
        <span style={{ fontSize: 22 }}>{CHANNEL_META[type]?.icon || '💬'}</span>
      );
  }
}

export default Channels;
