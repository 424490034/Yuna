/**
 * Gateway API 网关管理页面
 * 管理 API Key、模型别名和用量统计
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Button,
  Table,
  Form,
  Input,
  InputNumber,
  Switch,
  Select,
  Tabs,
  DatePicker,
  Spin,
  message,
  Tag,
  Space,
  Popconfirm,
} from 'antd';
import { Modal } from '../../../../components/Modal';
import { getAiWindowContainer } from '../../../../utils/windowContainer';
import {
  PlusOutlined,
  ReloadOutlined,
  CopyOutlined,
  KeyOutlined,
  LinkOutlined,
  BarChartOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
  useApiKeyList,
  useApiKeyCreate,
  useApiKeyRevoke,
  useModelAliasList,
  useModelAliasUpsert,
  useModelAliasDelete,
  useUsageQuery,
  type ApiKeyInfo,
  type ModelAlias,
  type UsageSummary,
} from '../../apis/gateway';
import {
  PageContainer,
  Header,
  Title,
  Actions,
  Content,
  Section,
  SectionTitle,
  StatsGrid,
  StatCard,
  StatLabel,
  StatValue,
  StatUnit,
  LoadingContainer,
  EmptyState,
  CodeBlock,
  CopyHint,
  ModalContentWrapper,
} from './GatewayStyles';

/* API Key 创建表单值 */
interface ApiKeyFormValues {
  name: string;
  rateLimitPerMinute: number;
  expiresAt?: number;
}

/* 模型别名表单值 */
interface ModelAliasFormValues {
  externalModel: string;
  provider: string;
  modelId: string;
  displayName?: string;
  enabled: boolean;
}

/* 新创建的 API Key 信息 */
interface NewApiKey {
  keyId: string;
  rawKey: string;
  name: string;
}

/* 主页面组件 */
export function Gateway() {
  /* API hooks */
  const [, fetchApiKeyList] = useApiKeyList();
  const [, fetchApiKeyCreate] = useApiKeyCreate();
  const [, fetchApiKeyRevoke] = useApiKeyRevoke();
  const [, fetchModelAliasList] = useModelAliasList();
  const [, fetchModelAliasUpsert] = useModelAliasUpsert();
  const [, fetchModelAliasDelete] = useModelAliasDelete();
  const [, fetchUsageQuery] = useUsageQuery();

  /* 保存 fetch 函数引用 */
  const fetchApiKeyListRef = useRef(fetchApiKeyList);
  const fetchApiKeyCreateRef = useRef(fetchApiKeyCreate);
  const fetchApiKeyRevokeRef = useRef(fetchApiKeyRevoke);
  const fetchModelAliasListRef = useRef(fetchModelAliasList);
  const fetchModelAliasUpsertRef = useRef(fetchModelAliasUpsert);
  const fetchModelAliasDeleteRef = useRef(fetchModelAliasDelete);
  const fetchUsageQueryRef = useRef(fetchUsageQuery);

  fetchApiKeyListRef.current = fetchApiKeyList;
  fetchApiKeyCreateRef.current = fetchApiKeyCreate;
  fetchApiKeyRevokeRef.current = fetchApiKeyRevoke;
  fetchModelAliasListRef.current = fetchModelAliasList;
  fetchModelAliasUpsertRef.current = fetchModelAliasUpsert;
  fetchModelAliasDeleteRef.current = fetchModelAliasDelete;
  fetchUsageQueryRef.current = fetchUsageQuery;

  /* 加载状态 */
  const [loading, setLoading] = useState(true);
  /* API Key 列表 */
  const [apiKeys, setApiKeys] = useState<ApiKeyInfo[]>([]);
  /* 模型别名列表 */
  const [modelAliases, setModelAliases] = useState<ModelAlias[]>([]);
  /* 用量统计 */
  const [usageStats, setUsageStats] = useState<UsageSummary | null>(null);
  /* 新创建的 API Key */
  const [newApiKey, setNewApiKey] = useState<NewApiKey | null>(null);
  /* API Key 创建弹窗 */
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  /* 模型别名弹窗 */
  const [showAliasModal, setShowAliasModal] = useState(false);
  /* 编辑中的别名 */
  const [editingAlias, setEditingAlias] = useState<ModelAlias | null>(null);
  /* 日期范围 */
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null);
  /* API Key 表单 */
  const [apiKeyForm] = Form.useForm<ApiKeyFormValues>();
  /* 模型别名表单 */
  const [aliasForm] = Form.useForm<ModelAliasFormValues>();

  /* 获取页面数据 */
  const fetchPageData = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, aliasesRes] = await Promise.all([
        fetchApiKeyListRef.current() as Promise<{
          data: { success: boolean; keys: ApiKeyInfo[]; error?: string };
        }>,
        fetchModelAliasListRef.current() as Promise<{
          data: { success: boolean; aliases: ModelAlias[]; error?: string };
        }>,
      ]);

      const keysData = keysRes.data;
      const aliasesData = aliasesRes.data;

      if (keysData.success) {
        setApiKeys(keysData.keys || []);
      }
      if (aliasesData.success) {
        setModelAliases(aliasesData.aliases || []);
      }
    } catch {
      message.error('加载网关数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  /* 初始化 */
  useEffect(() => {
    void fetchPageData();
  }, [fetchPageData]);

  /* 创建 API Key */
  const handleCreateApiKey = useCallback(async () => {
    try {
      const values = await apiKeyForm.validateFields();
      const res = await fetchApiKeyCreateRef.current({ data: values });
      const createData = res.data as {
        success: boolean;
        result?: NewApiKey;
        error?: string;
      };

      if (createData.success && createData.result) {
        setNewApiKey(createData.result);
        setShowApiKeyModal(false);
        apiKeyForm.resetFields();
        void fetchPageData();
      } else {
        message.error(createData.error || '创建失败');
      }
    } catch {
      // 表单验证失败
    }
  }, [apiKeyForm, fetchPageData]);

  /* 吊销 API Key */
  const handleRevokeApiKey = useCallback(
    async (keyId: string) => {
      try {
        await fetchApiKeyRevokeRef.current({ data: { keyId } });
        message.success('API Key 已吊销');
        void fetchPageData();
      } catch {
        message.error('吊销失败');
      }
    },
    [fetchPageData],
  );

  /* 复制 API Key */
  const handleCopyApiKey = useCallback((rawKey: string) => {
    navigator.clipboard.writeText(rawKey).then(
      () => message.success('已复制到剪贴板'),
      () => message.error('复制失败'),
    );
  }, []);

  /* 保存模型别名 */
  const handleSaveAlias = useCallback(async () => {
    try {
      const values = await aliasForm.validateFields();
      const res = await fetchModelAliasUpsertRef.current({ data: values });
      const aliasData = res.data as { success: boolean; error?: string };

      if (aliasData.success) {
        message.success(editingAlias ? '别名已更新' : '别名已添加');
        setShowAliasModal(false);
        setEditingAlias(null);
        aliasForm.resetFields();
        void fetchPageData();
      } else {
        message.error(aliasData.error || '保存失败');
      }
    } catch {
      // 表单验证失败
    }
  }, [editingAlias, aliasForm, fetchPageData]);

  /* 删除模型别名 */
  const handleDeleteAlias = useCallback(
    async (externalModel: string) => {
      try {
        await fetchModelAliasDeleteRef.current({ data: { externalModel } });
        message.success('别名已删除');
        void fetchPageData();
      } catch {
        message.error('删除失败');
      }
    },
    [fetchPageData],
  );

  /* 查询用量 */
  const handleQueryUsage = useCallback(async () => {
    if (!dateRange) {
      message.warning('请选择日期范围');
      return;
    }

    try {
      const res = await fetchUsageQueryRef.current({
        data: {
          start: dateRange[0].unix(),
          end: dateRange[1].unix(),
        },
      });
      const usageData = res.data as {
        success: boolean;
        summary?: UsageSummary;
        error?: string;
      };

      if (usageData.success && usageData.summary) {
        setUsageStats(usageData.summary);
      } else {
        message.error(usageData.error || '查询失败');
      }
    } catch {
      message.error('查询失败');
    }
  }, [dateRange]);

  /* 格式化时间戳 */
  const formatTimestamp = useCallback((ts: number): string => {
    return dayjs.unix(ts).format('YYYY-MM-DD HH:mm:ss');
  }, []);

  /* API Key 表格列 */
  const apiKeyColumns: ColumnsType<ApiKeyInfo> = [
    {
      title: '名称',
      dataIndex: 'name',
      key: 'name',
      width: 200,
    },
    {
      title: 'Key ID',
      dataIndex: 'keyId',
      key: 'keyId',
      width: 200,
      ellipsis: true,
      render: (keyId: string) => (
        <CodeBlock title={keyId}>
          {keyId.substring(0, 16)}...
        </CodeBlock>
      ),
    },
    {
      title: '速率限制',
      dataIndex: 'rateLimitPerMinute',
      key: 'rateLimitPerMinute',
      width: 100,
      render: (rpm: number) => `${rpm} RPM`,
    },
    {
      title: '状态',
      dataIndex: 'revoked',
      key: 'revoked',
      width: 80,
      render: (revoked: boolean) =>
        revoked ? <Tag color="red">已吊销</Tag> : <Tag color="green">活跃</Tag>,
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (ts: number) => formatTimestamp(ts),
    },
    {
      title: '最后使用',
      dataIndex: 'lastUsedAt',
      key: 'lastUsedAt',
      width: 180,
      render: (ts?: number) => (ts ? formatTimestamp(ts) : '从未使用'),
    },
    {
      title: '操作',
      key: 'actions',
      width: 120,
      render: (_, record) => (
        <Space>
          {!record.revoked && (
            <Popconfirm
              title="确定要吊销此 API Key 吗？"
              onConfirm={() => {
                void handleRevokeApiKey(record.keyId);
              }}
              getPopupContainer={getAiWindowContainer}
            >
              <Button size="small" danger>
                吊销
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  /* 模型别名表格列 */
  const aliasColumns: ColumnsType<ModelAlias> = [
    {
      title: '外部模型名',
      dataIndex: 'externalModel',
      key: 'externalModel',
      width: 200,
    },
    {
      title: '显示名',
      dataIndex: 'displayName',
      key: 'displayName',
      width: 150,
      render: (name?: string) => name || '-',
    },
    {
      title: 'Provider',
      dataIndex: 'provider',
      key: 'provider',
      width: 150,
    },
    {
      title: '内部 Model ID',
      dataIndex: 'modelId',
      key: 'modelId',
      width: 200,
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      key: 'enabled',
      width: 80,
      render: (enabled: boolean) =>
        enabled ? <Tag color="green">启用</Tag> : <Tag color="default">禁用</Tag>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 150,
      render: (_, record) => (
        <Space>
          <Button
            size="small"
            onClick={() => {
              setEditingAlias(record);
              aliasForm.setFieldsValue({
                externalModel: record.externalModel,
                provider: record.provider,
                modelId: record.modelId,
                displayName: record.displayName,
                enabled: record.enabled,
              });
              setShowAliasModal(true);
            }}
          >
            编辑
          </Button>
          <Popconfirm
            title="确定要删除此别名吗？"
            onConfirm={() => {
              void handleDeleteAlias(record.externalModel);
            }}
            getPopupContainer={getAiWindowContainer}
          >
            <Button size="small" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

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
        <Title>API 网关</Title>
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
        <Tabs
          defaultActiveKey="apikeys"
          items={[
            {
              key: 'apikeys',
              label: (
                <span>
                  <KeyOutlined />
                  API Key 管理
                </span>
              ),
              children: (
                <Section>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                    <SectionTitle>API Keys</SectionTitle>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        apiKeyForm.resetFields();
                        apiKeyForm.setFieldsValue({ rateLimitPerMinute: 60 });
                        setShowApiKeyModal(true);
                      }}
                    >
                      创建 API Key
                    </Button>
                  </div>
                  {apiKeys.length > 0 ? (
                    <Table
                      columns={apiKeyColumns}
                      dataSource={apiKeys}
                      rowKey="keyId"
                      pagination={false}
                      size="middle"
                    />
                  ) : (
                    <EmptyState>
                      <KeyOutlined style={{ fontSize: 48, opacity: 0.3, marginBottom: 16 }} />
                      <span>暂无 API Key，点击上方按钮创建</span>
                    </EmptyState>
                  )}
                </Section>
              ),
            },
            {
              key: 'aliases',
              label: (
                <span>
                  <LinkOutlined />
                  模型别名
                </span>
              ),
              children: (
                <Section>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                    <SectionTitle>模型别名映射</SectionTitle>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setEditingAlias(null);
                        aliasForm.resetFields();
                        aliasForm.setFieldsValue({ enabled: true });
                        setShowAliasModal(true);
                      }}
                    >
                      添加别名
                    </Button>
                  </div>
                  {modelAliases.length > 0 ? (
                    <Table
                      columns={aliasColumns}
                      dataSource={modelAliases}
                      rowKey="externalModel"
                      pagination={false}
                      size="middle"
                    />
                  ) : (
                    <EmptyState>
                      <LinkOutlined style={{ fontSize: 48, opacity: 0.3, marginBottom: 16 }} />
                      <span>暂无模型别名，点击上方按钮添加</span>
                    </EmptyState>
                  )}
                </Section>
              ),
            },
            {
              key: 'usage',
              label: (
                <span>
                  <BarChartOutlined />
                  用量统计
                </span>
              ),
              children: (
                <Section>
                  <SectionTitle>用量统计</SectionTitle>
                  <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
                    <DatePicker.RangePicker
                      value={dateRange}
                      onChange={(dates) => {
                        setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null);
                      }}
                    />
                    <Button
                      type="primary"
                      onClick={() => {
                        void handleQueryUsage();
                      }}
                    >
                      查询
                    </Button>
                  </div>
                  {usageStats ? (
                    <StatsGrid>
                      <StatCard>
                        <StatLabel>总请求数</StatLabel>
                        <StatValue>
                          {usageStats.totalRequests.toLocaleString()}
                          <StatUnit>次</StatUnit>
                        </StatValue>
                      </StatCard>
                      <StatCard>
                        <StatLabel>总输入 Tokens</StatLabel>
                        <StatValue>
                          {usageStats.totalInputTokens.toLocaleString()}
                        </StatValue>
                      </StatCard>
                      <StatCard>
                        <StatLabel>总输出 Tokens</StatLabel>
                        <StatValue>
                          {usageStats.totalOutputTokens.toLocaleString()}
                        </StatValue>
                      </StatCard>
                      <StatCard>
                        <StatLabel>总 Tokens</StatLabel>
                        <StatValue>
                          {usageStats.totalTokens.toLocaleString()}
                        </StatValue>
                      </StatCard>
                    </StatsGrid>
                  ) : (
                    <EmptyState>
                      <BarChartOutlined style={{ fontSize: 48, opacity: 0.3, marginBottom: 16 }} />
                      <span>选择日期范围后点击查询</span>
                    </EmptyState>
                  )}
                </Section>
              ),
            },
          ]}
        />
      </Content>

      {/* API Key 创建弹窗 */}
      <Modal
        title="创建 API Key"
        open={showApiKeyModal}
        onOk={() => {
          void handleCreateApiKey();
        }}
        onCancel={() => {
          setShowApiKeyModal(false);
          apiKeyForm.resetFields();
        }}
        okText="创建"
        cancelText="取消"
        destroyOnHidden
        getContainer={() => getAiWindowContainer()}
      >
        <ModalContentWrapper>
          <Form
            form={apiKeyForm}
            layout="vertical"
            style={{ marginTop: 16 }}
          >
            <Form.Item
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入名称' }]}
            >
              <Input placeholder="例如：生产环境" />
            </Form.Item>
            <Form.Item
              name="rateLimitPerMinute"
              label="速率限制（RPM）"
              rules={[{ required: true, message: '请输入速率限制' }]}
            >
              <InputNumber min={1} max={10000} style={{ width: '100%' }} />
            </Form.Item>
          </Form>
        </ModalContentWrapper>
      </Modal>

      {/* 新 Key 展示弹窗 */}
      <Modal
        title="API Key 创建成功"
        open={!!newApiKey}
        onOk={() => setNewApiKey(null)}
        onCancel={() => setNewApiKey(null)}
        okText="确认"
        cancelText="关闭"
        getContainer={() => getAiWindowContainer()}
      >
        <ModalContentWrapper>
          <p style={{ marginBottom: 8 }}>请复制并保存此 API Key，关闭后将无法再次查看：</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CodeBlock style={{ flex: 1 }}>{newApiKey?.rawKey}</CodeBlock>
            <CopyHint
              onClick={() => {
                if (newApiKey) {
                  handleCopyApiKey(newApiKey.rawKey);
                }
              }}
            >
              <CopyOutlined /> 复制
            </CopyHint>
          </div>
        </ModalContentWrapper>
      </Modal>

      {/* 模型别名弹窗 */}
      <Modal
        title={editingAlias ? '编辑模型别名' : '添加模型别名'}
        open={showAliasModal}
        onOk={() => {
          void handleSaveAlias();
        }}
        onCancel={() => {
          setShowAliasModal(false);
          setEditingAlias(null);
          aliasForm.resetFields();
        }}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
        getContainer={() => getAiWindowContainer()}
      >
        <ModalContentWrapper>
          <Form
            form={aliasForm}
            layout="vertical"
            style={{ marginTop: 16 }}
          >
            <Form.Item
              name="externalModel"
              label="外部模型名"
              rules={[{ required: true, message: '请输入外部模型名' }]}
            >
              <Input
                placeholder="例如：gpt-4o"
                disabled={!!editingAlias}
              />
            </Form.Item>
            <Form.Item
              name="displayName"
              label="显示名"
            >
              <Input placeholder="例如：GPT-4o" />
            </Form.Item>
            <Form.Item
              name="provider"
              label="Provider"
              rules={[{ required: true, message: '请选择 Provider' }]}
            >
              <Select placeholder="选择 Provider">
                <Select.Option value="openai">OpenAI</Select.Option>
                <Select.Option value="anthropic">Anthropic</Select.Option>
                <Select.Option value="google">Google</Select.Option>
                <Select.Option value="deepseek">DeepSeek</Select.Option>
                <Select.Option value="other">Other</Select.Option>
              </Select>
            </Form.Item>
            <Form.Item
              name="modelId"
              label="内部 Model ID"
              rules={[{ required: true, message: '请输入内部 Model ID' }]}
            >
              <Input placeholder="例如：gpt-4o-2024-08-06" />
            </Form.Item>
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
    </PageContainer>
  );
}

export default Gateway;