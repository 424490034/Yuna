/**
 * Channels 渠道管理页面
 * 管理 AI 多渠道接入配置（Discord/Telegram/飞书/微信）
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Button, Form, Input, Select, Switch, Spin, message } from 'antd';
import { Modal } from '../../../../components/Modal';
import {
  PlusOutlined,
  DeleteOutlined,
  ReloadOutlined,
  ExclamationCircleOutlined,
  LinkOutlined,
  DisconnectOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import {
  useChannelList,
  useChannelConfig,
  useChannelDelete,
  useChannelBinding,
  useChannelClearBinding,
  useChannelTypes,
  useChannelForm,
  useChannelConnect,
  useChannelDisconnect,
  useAgentList,
  type ChannelAccountGroup,
  type ChannelTypeInfo,
  type AgentSummary,
} from '../../apis/channel';
import {
  PageContainer,
  Header,
  Title,
  Actions,
  Content,
  SectionTitle,
  ConfiguredSection,
  ChannelList,
  ChannelCard,
  ChannelHeaderRow,
  ChannelInfo,
  ChannelIcon,
  ChannelName,
  ChannelType,
  StatusDot,
  StatusLabel,
  CardActions,
  AccountList,
  AccountItem,
  AccountInfo,
  AccountName,
  AccountError,
  AccountActions,
  BindLabel,
  SupportedGrid,
  SupportedCard,
  SupportedIcon,
  SupportedContent,
  SupportedName,
  SupportedDesc,
  LoadingContainer,
  EmptyState,
  ModalContentWrapper,
} from './ChannelsStyles';

/* 渠道图标映射 */
const CHANNEL_ICONS: Record<string, string> = {
  discord: '💬',
  telegram: '✈️',
  feishu: '🐦',
  wechat: '💚',
};

/* 渠道名称映射 */
const CHANNEL_NAMES: Record<string, string> = {
  discord: 'Discord',
  telegram: 'Telegram',
  feishu: '飞书',
  wechat: '微信',
};

/* 渠道描述映射 */
const CHANNEL_DESCRIPTIONS: Record<string, string> = {
  discord: '通过 Discord Bot 接入 AI 对话',
  telegram: '通过 Telegram Bot 接入 AI 对话',
  feishu: '通过飞书机器人接入 AI 对话',
  wechat: '通过微信公众号接入 AI 对话',
};

/* 删除目标 */
interface DeleteTarget {
  channelType: string;
  accountId?: string;
}

/* 配置表单值 */
interface ConfigFormValues {
  token: string;
  appId?: string;
  appSecret?: string;
  verifyToken?: string;
  encryptKey?: string;
  enabled: boolean;
}

/* 主页面组件 */
export function Channels() {
  /* API hooks */
  const [, fetchChannelList] = useChannelList();
  const [, fetchChannelConfig] = useChannelConfig();
  const [, fetchChannelDelete] = useChannelDelete();
  const [, fetchChannelBinding] = useChannelBinding();
  const [, fetchChannelClearBinding] = useChannelClearBinding();
  const [, fetchChannelTypes] = useChannelTypes();
  const [, fetchChannelForm] = useChannelForm();
  const [, fetchChannelConnect] = useChannelConnect();
  const [, fetchChannelDisconnect] = useChannelDisconnect();
  const [, fetchAgentList] = useAgentList();

  /* 保存 fetch 函数引用 */
  const fetchChannelListRef = useRef(fetchChannelList);
  const fetchChannelConfigRef = useRef(fetchChannelConfig);
  const fetchChannelDeleteRef = useRef(fetchChannelDelete);
  const fetchChannelBindingRef = useRef(fetchChannelBinding);
  const fetchChannelClearBindingRef = useRef(fetchChannelClearBinding);
  const fetchChannelTypesRef = useRef(fetchChannelTypes);
  const fetchChannelFormRef = useRef(fetchChannelForm);
  const fetchChannelConnectRef = useRef(fetchChannelConnect);
  const fetchChannelDisconnectRef = useRef(fetchChannelDisconnect);
  const fetchAgentListRef = useRef(fetchAgentList);

  fetchChannelListRef.current = fetchChannelList;
  fetchChannelConfigRef.current = fetchChannelConfig;
  fetchChannelDeleteRef.current = fetchChannelDelete;
  fetchChannelBindingRef.current = fetchChannelBinding;
  fetchChannelClearBindingRef.current = fetchChannelClearBinding;
  fetchChannelTypesRef.current = fetchChannelTypes;
  fetchChannelFormRef.current = fetchChannelForm;
  fetchChannelConnectRef.current = fetchChannelConnect;
  fetchChannelDisconnectRef.current = fetchChannelDisconnect;
  fetchAgentListRef.current = fetchAgentList;

  /* 加载状态 */
  const [loading, setLoading] = useState(true);
  /* 渠道分组数据 */
  const [channelGroups, setChannelGroups] = useState<ChannelAccountGroup[]>([]);
  /* 渠道类型列表 */
  const [channelTypes, setChannelTypes] = useState<ChannelTypeInfo[]>([]);
  /* Agent 列表 */
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  /* 配置弹窗状态 */
  const [showConfigModal, setShowConfigModal] = useState(false);
  /* 选中的渠道类型 */
  const [selectedChannelType, setSelectedChannelType] = useState('');
  /* 选中的账号 ID */
  const [selectedAccountId, setSelectedAccountId] = useState<string | undefined>();
  /* 是否编辑模式 */
  const [isEditMode, setIsEditMode] = useState(false);
  /* 删除目标 */
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  /* 配置表单 */
  const [configForm] = Form.useForm<ConfigFormValues>();

  /* 获取页面数据 */
  const fetchPageData = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, typesRes, agentsRes] = await Promise.all([
        fetchChannelListRef.current() as Promise<{
          data: { success: boolean; channels: ChannelAccountGroup[]; error?: string };
        }>,
        fetchChannelTypesRef.current() as Promise<{
          data: { success: boolean; types: ChannelTypeInfo[] };
        }>,
        fetchAgentListRef.current() as Promise<{
          data: { success: boolean; agents: AgentSummary[] };
        }>,
      ]);

      const listData = listRes.data;
      const typesData = typesRes.data;

      if (listData.success) {
        setChannelGroups(listData.channels || []);
      }

      if (typesData.success) {
        setChannelTypes(typesData.types || []);
      }

      const agentsData = agentsRes.data;
      if (agentsData.success) {
        setAgents(agentsData.agents || []);
      }
    } catch {
      message.error('加载渠道数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  /* 初始化 */
  useEffect(() => {
    void fetchPageData();
  }, [fetchPageData]);

  /* 已配置的渠道类型 */
  const configuredTypes = useMemo(
    () => channelGroups.map((g) => g.channelType),
    [channelGroups],
  );

  /* 按类型分组 */
  const groupedByType = useMemo(() => {
    return Object.fromEntries(channelGroups.map((g) => [g.channelType, g]));
  }, [channelGroups]);

  /* 已配置的渠道组 */
  const configuredGroups = useMemo(() => {
    const known = channelTypes
      .map((t) => groupedByType[t.type])
      .filter((g): g is ChannelAccountGroup => Boolean(g));
    const unknown = channelGroups.filter(
      (g) => !channelTypes.some((t) => t.type === g.channelType),
    );
    return [...known, ...unknown];
  }, [channelGroups, channelTypes, groupedByType]);

  /* 未配置的渠道 */
  const unsupportedTypes = channelTypes.filter(
    (t) => !configuredTypes.includes(t.type),
  );

  /* 状态标签映射 */
  const statusLabel = useCallback(
    (status: string): string => {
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

  /* Agent 下拉选项 */
  const agentOptions = useMemo(
    () => [
      { value: '', label: '未分配' },
      ...agents.map((agent) => ({
        value: agent.id,
        label: agent.isDefault ? `${agent.name}（默认）` : agent.name,
      })),
    ],
    [agents],
  );

  /* 打开新增配置弹窗 */
  const handleAddChannel = useCallback(
    (channelType: string) => {
      setSelectedChannelType(channelType);
      setSelectedAccountId(undefined);
      setIsEditMode(false);
      configForm.resetFields();
      configForm.setFieldsValue({ enabled: true });
      setShowConfigModal(true);
    },
    [configForm],
  );

  /* 打开编辑配置弹窗 */
  const handleEditChannel = useCallback(
    async (channelType: string, accountId: string) => {
      setSelectedChannelType(channelType);
      setSelectedAccountId(accountId);
      setIsEditMode(true);
      configForm.resetFields();

      try {
        const formRes = await fetchChannelFormRef.current({
          data: { channelType, accountId },
        });
        const formData = formRes.data as { success: boolean; values?: Record<string, string> };
        if (formData.success && formData.values) {
          configForm.setFieldsValue({
            token: formData.values.token || '',
            appId: formData.values.appId || '',
            appSecret: formData.values.appSecret || '',
            verifyToken: formData.values.verifyToken || '',
            encryptKey: formData.values.encryptKey || '',
            enabled: formData.values.enabled !== 'false',
          });
        } else {
          configForm.setFieldsValue({ enabled: true });
        }
      } catch {
        configForm.setFieldsValue({ enabled: true });
      }

      setShowConfigModal(true);
    },
    [configForm],
  );

  /* 保存配置 */
  const handleSaveConfig = useCallback(async () => {
    try {
      const values = await configForm.validateFields();
      const params = {
        channelType: selectedChannelType,
        accountId: selectedAccountId || `${selectedChannelType}-${Date.now()}`,
        token: values.token,
        appId: values.appId,
        appSecret: values.appSecret,
        verifyToken: values.verifyToken,
        encryptKey: values.encryptKey,
        enabled: values.enabled,
      };

      const res = await fetchChannelConfigRef.current({ data: params });
      const configData = res.data as { success: boolean; error?: string };

      if (configData.success) {
        message.success(isEditMode ? '配置已更新' : '渠道已添加');
        setShowConfigModal(false);
        void fetchPageData();
      } else {
        message.error(configData.error || '保存失败');
      }
    } catch {
      // 表单验证失败
    }
  }, [selectedChannelType, selectedAccountId, isEditMode, configForm, fetchPageData]);

  /* 删除渠道/账号 */
  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;

    try {
      const res = await fetchChannelDeleteRef.current({
        data: {
          channelType: deleteTarget.channelType,
          accountId: deleteTarget.accountId,
        },
      });
      const deleteData = res.data as { success: boolean; error?: string };

      if (deleteData.success) {
        message.success(deleteTarget.accountId ? '账号已删除' : '渠道已删除');
        void fetchPageData();
      } else {
        message.error(deleteData.error || '删除失败');
      }
    } catch {
      message.error('删除失败');
    } finally {
      setDeleteTarget(null);
    }
  }, [deleteTarget, fetchPageData]);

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
        message.success('绑定已更新');
        void fetchPageData();
      } catch {
        message.error('绑定失败');
      }
    },
    [fetchPageData],
  );

  /* 连接渠道 */
  const handleConnectChannel = useCallback(
    async (channelType: string, accountId: string) => {
      try {
        const res = await fetchChannelConnectRef.current({
          data: { channelType, accountId },
        });
        const connectData = res.data as { success: boolean; error?: string };
        if (connectData.success) {
          message.success('渠道已连接');
          void fetchPageData();
        } else {
          message.error(connectData.error || '连接失败');
        }
      } catch {
        message.error('连接失败');
      }
    },
    [fetchPageData],
  );

  /* 断开渠道 */
  const handleDisconnectChannel = useCallback(
    async (channelType: string, accountId: string) => {
      try {
        const res = await fetchChannelDisconnectRef.current({
          data: { channelType, accountId },
        });
        const disconnectData = res.data as { success: boolean; error?: string };
        if (disconnectData.success) {
          message.success('渠道已断开');
          void fetchPageData();
        } else {
          message.error(disconnectData.error || '断开失败');
        }
      } catch {
        message.error('断开失败');
      }
    },
    [fetchPageData],
  );

  /* 获取渠道图标 */
  const getChannelIcon = useCallback((type: string): string => {
    return CHANNEL_ICONS[type] || '💬';
  }, []);

  /* 获取渠道名称 */
  const getChannelName = useCallback((type: string): string => {
    return CHANNEL_NAMES[type] || type;
  }, []);

  /* 获取渠道描述 */
  const getChannelDescription = useCallback((type: string): string => {
    return CHANNEL_DESCRIPTIONS[type] || '接入 AI 对话';
  }, []);

  /* 加载状态 */
  if (loading) {
    return (
      <LoadingContainer>
        <Spin size="large" />
      </LoadingContainer>
    );
  }

  return (
    <PageContainer>
      {/* 头部 */}
      <Header>
        <Title>渠道管理</Title>
        <Actions>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              void fetchPageData();
            }}
          >
            刷新
          </Button>
        </Actions>
      </Header>

      <Content>
        {/* 已配置渠道 */}
        {configuredGroups.length > 0 && (
          <ConfiguredSection>
            <SectionTitle>已配置渠道</SectionTitle>
            <ChannelList>
              {configuredGroups.map((group) => (
                <ChannelCard key={group.channelType}>
                  <ChannelHeaderRow>
                    <ChannelInfo>
                      <ChannelIcon>{getChannelIcon(group.channelType)}</ChannelIcon>
                      <div>
                        <ChannelName>{getChannelName(group.channelType)}</ChannelName>
                        <ChannelType>{group.channelType}</ChannelType>
                        <StatusDot $status={group.status} />
                        <StatusLabel>{statusLabel(group.status)}</StatusLabel>
                      </div>
                    </ChannelInfo>
                    <CardActions>
                      <Button
                        size="small"
                        icon={<PlusOutlined />}
                        onClick={() => handleAddChannel(group.channelType)}
                      >
                        添加账号
                      </Button>
                      <Button
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() =>
                          setDeleteTarget({ channelType: group.channelType })
                        }
                      >
                        删除渠道
                      </Button>
                    </CardActions>
                  </ChannelHeaderRow>

                  {/* 账号列表 */}
                  <AccountList>
                    {group.accounts.map((account) => (
                      <AccountItem
                        key={`${group.channelType}-${account.accountId}`}
                      >
                        <AccountInfo>
                          <AccountName>
                            {account.accountId === 'default' && account.name === account.accountId
                              ? '主账号'
                              : account.name}
                          </AccountName>
                          {account.lastError && (
                            <AccountError>{account.lastError}</AccountError>
                          )}
                        </AccountInfo>
                        <AccountActions>
                          <BindLabel>绑定 Agent</BindLabel>
                          <Select
                            size="small"
                            value={account.agentId || ''}
                            options={agentOptions}
                            onChange={(value) => {
                              void handleBindAgent(
                                group.channelType,
                                account.accountId,
                                value,
                              );
                            }}
                          />
                          {account.status === 'connected' ? (
                            <Button
                              size="small"
                              icon={<DisconnectOutlined />}
                              onClick={() => {
                                void handleDisconnectChannel(
                                  group.channelType,
                                  account.accountId,
                                );
                              }}
                            >
                              断开
                            </Button>
                          ) : (
                            <Button
                              size="small"
                              type="primary"
                              icon={<LinkOutlined />}
                              onClick={() => {
                                void handleConnectChannel(
                                  group.channelType,
                                  account.accountId,
                                );
                              }}
                            >
                              连接
                            </Button>
                          )}
                          <Button
                            size="small"
                            onClick={() => {
                              void handleEditChannel(
                                group.channelType,
                                account.accountId,
                              );
                            }}
                          >
                            编辑
                          </Button>
                          <Button
                            size="small"
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() =>
                              setDeleteTarget({
                                channelType: group.channelType,
                                accountId: account.accountId,
                              })
                            }
                          />
                        </AccountActions>
                      </AccountItem>
                    ))}
                  </AccountList>
                </ChannelCard>
              ))}
            </ChannelList>
          </ConfiguredSection>
        )}

        {/* 支持的渠道 */}
        <div>
          <SectionTitle>支持的渠道</SectionTitle>
          {unsupportedTypes.length > 0 ? (
            <SupportedGrid>
              {unsupportedTypes.map((type) => (
                <SupportedCard
                  key={type.type}
                  onClick={() => handleAddChannel(type.type)}
                >
                  <SupportedIcon>
                    {getChannelIcon(type.type)}
                  </SupportedIcon>
                  <SupportedContent>
                    <SupportedName>
                      {type.name || getChannelName(type.type)}
                    </SupportedName>
                    <SupportedDesc>
                      {type.description || getChannelDescription(type.type)}
                    </SupportedDesc>
                  </SupportedContent>
                </SupportedCard>
              ))}
            </SupportedGrid>
          ) : (
            !configuredGroups.length && (
              <EmptyState>
                <ExclamationCircleOutlined
                  style={{ fontSize: 48, color: Color.TextDesc, marginBottom: 16 }}
                />
                <span>暂无可用渠道类型</span>
              </EmptyState>
            )
          )}
        </div>
      </Content>

      {/* 配置弹窗 */}
      <Modal
        title={isEditMode ? '编辑渠道配置' : '添加渠道配置'}
        open={showConfigModal}
        onOk={() => {
          void handleSaveConfig();
        }}
        onCancel={() => {
          setShowConfigModal(false);
        }}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <ModalContentWrapper>
          <Form
            form={configForm}
            layout="vertical"
            style={{ marginTop: 16 }}
          >
            <Form.Item
              label="渠道类型"
            >
              <Input
                value={getChannelName(selectedChannelType)}
                disabled
              />
            </Form.Item>

            <Form.Item
              name="token"
              label="Bot Token"
              rules={[{ required: true, message: '请输入 Bot Token' }]}
            >
              <Input.Password placeholder="请输入 Bot Token" />
            </Form.Item>

            {selectedChannelType === 'feishu' && (
              <>
                <Form.Item
                  name="appId"
                  label="App ID"
                >
                  <Input placeholder="请输入 App ID" />
                </Form.Item>
                <Form.Item
                  name="appSecret"
                  label="App Secret"
                >
                  <Input.Password placeholder="请输入 App Secret" />
                </Form.Item>
              </>
            )}

            {selectedChannelType === 'wechat' && (
              <Form.Item
                name="verifyToken"
                label="验证 Token"
              >
                <Input placeholder="请输入验证 Token" />
              </Form.Item>
            )}

            <Form.Item
              name="enabled"
              label="启用"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </Form>
        </ModalContentWrapper>
      </Modal>

      {/* 删除确认弹窗 */}
      <Modal
        title="确认删除"
        open={!!deleteTarget}
        onOk={() => {
          void handleDelete();
        }}
        onCancel={() => setDeleteTarget(null)}
        okText="删除"
        cancelText="取消"
        okButtonProps={{ danger: true }}
      >
        <ModalContentWrapper>
          <p>
            {deleteTarget?.accountId
              ? '确定要删除这个账号吗？'
              : '确定要删除这个渠道吗？所有账号配置都将被删除。'}
          </p>
        </ModalContentWrapper>
      </Modal>
    </PageContainer>
  );
}

export default Channels;