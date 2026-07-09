/**
 * 消息路由可视化页面
 * 展示 Agent 与 Channel 的路由绑定关系
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReloadOutlined,
  PlusOutlined,
  DeleteOutlined,
  ApiOutlined,
  RobotOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { useBindingsStore } from '../../stores/bindings';
import { useAgentsStore } from '../../stores/agents';
import { useMessage } from '../../../../hooks/useMessage';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { subscribeHostEvent } from '../../lib/host-events';
import {
  useBindingList,
  useBindingGraph,
  useBindingStats,
  useBindingChannels,
  useBindingToggle,
  useBindingDelete,
  useBindingTest,
} from '../../apis/binding';
import type { BindingTestParams } from '../../types/binding';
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
  StatsContainer,
  StatCard,
  StatLabel,
  StatValue,
  MainContent,
  GraphSection,
  GraphHeader,
  GraphTitle,
  GraphContent,
  RulesSection,
  RulesHeader,
  RulesTitle,
  RulesContent,
  RuleCard,
  RuleInfo,
  RuleName,
  RuleDescription,
  RuleMeta,
  MetaTag,
  ActionButton,
  SwitchContainer,
  ToggleSwitch,
  EmptyState,
  EmptyText,
  LoadingContainer,
} from './BindingsStyles';

/* 渠道图标映射 */
const CHANNEL_ICONS: Record<string, string> = {
  telegram: '📱',
  discord: '💬',
  whatsapp: '📞',
  wechat: '💬',
  dingtalk: '🔔',
  feishu: '🐦',
  wecom: '💼',
  qqbot: '🐧',
};

/* 渠道名称映射 */
const CHANNEL_NAMES: Record<string, string> = {
  telegram: 'Telegram',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  wechat: '微信',
  dingtalk: '钉钉',
  feishu: '飞书',
  wecom: '企业微信',
  qqbot: 'QQ机器人',
};

export function Bindings() {
  const { success, error } = useMessage();
  /* store 状态和 setter */
  const bindings = useBindingsStore((s) => s.bindings);
  const graphData = useBindingsStore((s) => s.graphData);
  const stats = useBindingsStore((s) => s.stats);
  const loading = useBindingsStore((s) => s.loading);
  const selectedBinding = useBindingsStore((s) => s.selectedBinding);
  const testResult = useBindingsStore((s) => s.testResult);
  const testLoading = useBindingsStore((s) => s.testLoading);
  const setBindings = useBindingsStore((s) => s.setBindings);
  const setGraphData = useBindingsStore((s) => s.setGraphData);
  const setStats = useBindingsStore((s) => s.setStats);
  const setLoading = useBindingsStore((s) => s.setLoading);
  const selectBinding = useBindingsStore((s) => s.selectBinding);
  const setTestResult = useBindingsStore((s) => s.setTestResult);
  const setTestLoading = useBindingsStore((s) => s.setTestLoading);
  const clearTestResult = useBindingsStore((s) => s.clearTestResult);
  const { agents } = useAgentsStore();

  /* API hooks（auto 模式） */
  const [listResp, listFetch] = useBindingList();
  const [graphResp, graphFetch] = useBindingGraph();
  const [statsResp, statsFetch] = useBindingStats();
  const [, channelsFetch] = useBindingChannels();
  /* API hooks（manual 模式） */
  const [, toggleFetch] = useBindingToggle();
  const [, deleteFetch] = useBindingDelete();
  const [, testFetch] = useBindingTest();

  /* fetch 函数 ref（避免 useEffect 依赖） */
  const listFetchRef = useRef(listFetch);
  listFetchRef.current = listFetch;
  const graphFetchRef = useRef(graphFetch);
  graphFetchRef.current = graphFetch;
  const statsFetchRef = useRef(statsFetch);
  statsFetchRef.current = statsFetch;
  const channelsFetchRef = useRef(channelsFetch);
  channelsFetchRef.current = channelsFetch;

  const [showTestPanel, setShowTestPanel] = useState(false);
  const [testParams, setTestParams] = useState<BindingTestParams>({
    channel: '',
  });
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    bindingId?: string;
    bindingName?: string;
  }>({ open: false });

  /* 同步列表数据到 store */
  useEffect(() => {
    if (listResp.data?.bindings) {
      setBindings(listResp.data.bindings);
    }
  }, [listResp.data, setBindings]);

  /* 同步图数据到 store */
  useEffect(() => {
    if (graphResp.data?.graph) {
      setGraphData(graphResp.data.graph);
    }
  }, [graphResp.data, setGraphData]);

  /* 同步统计数据到 store */
  useEffect(() => {
    if (statsResp.data?.stats) {
      setStats(statsResp.data.stats);
    }
  }, [statsResp.data, setStats]);

  /* 同步加载状态 */
  useEffect(() => {
    setLoading(listResp.loading);
  }, [listResp.loading, setLoading]);

  /* 订阅绑定变更事件 */
  useEffect(() => {
    const unsubscribe = subscribeHostEvent('gateway:binding-changed', () => {
      void Promise.all([
        listFetchRef.current(),
        graphFetchRef.current(),
        statsFetchRef.current(),
        channelsFetchRef.current(),
      ]);
    });
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  /* 刷新所有数据 */
  const handleRefresh = useCallback(async () => {
    try {
      await Promise.all([
        listFetchRef.current(),
        graphFetchRef.current(),
        statsFetchRef.current(),
        channelsFetchRef.current(),
      ]);
    } catch {
      /* 忽略刷新错误 */
    }
  }, []);

  /* 获取 Agent 名称 */
  const getAgentName = useCallback(
    (agentId: string): string => {
      const agent = agents.find((a) => a.id === agentId);
      return agent?.name || agentId;
    },
    [agents],
  );

  /* 切换规则状态 */
  const handleToggle = useCallback(
    async (id: string, enabled: boolean) => {
      try {
        await toggleFetch({ data: { id, enabled } });
        success(enabled ? '规则已启用' : '规则已禁用');
        void listFetchRef.current();
      } catch (err) {
        error(`操作失败: ${String(err)}`);
      }
    },
    [toggleFetch, success, error],
  );

  /* 删除规则 */
  const handleDelete = useCallback(
    async (id: string) => {
      try {
        await deleteFetch({ data: { id } });
        success('规则已删除');
        setDeleteConfirm({ open: false });
        if (selectedBinding?.id === id) {
          selectBinding(null);
        }
        void listFetchRef.current();
      } catch (err) {
        error(`删除失败: ${String(err)}`);
      }
    },
    [deleteFetch, selectedBinding, selectBinding, success, error],
  );

  /* 测试路由匹配 */
  const handleTest = useCallback(async () => {
    try {
      setTestLoading(true);
      const resp = await testFetch({ data: testParams });
      const result = resp.data?.result;
      if (result) {
        setTestResult(result);
        if (result.matched) {
          success(`匹配成功: ${result.agentName || result.agentId}`);
        } else {
          error('未找到匹配的规则');
        }
      }
    } catch (err) {
      error(`测试失败: ${String(err)}`);
    } finally {
      setTestLoading(false);
    }
  }, [testFetch, testParams, success, error, setTestResult, setTestLoading]);

  /* 渲染图节点 */
  const renderGraphNodes = useMemo(() => {
    return graphData.nodes.map((node) => (
      <div
        key={node.id}
        className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/50"
      >
        {node.type === 'channel' ? (
          <span className="text-[16px]">{CHANNEL_ICONS[node.id] || '📡'}</span>
        ) : (
          <RobotOutlined style={{ fontSize: 16, color: 'hsl(263, 70%, 50%)' }} />
        )}
        <span className="text-[13px] font-medium text-foreground">
          {node.type === 'channel' ? CHANNEL_NAMES[node.id] || node.label : node.label}
        </span>
      </div>
    ));
  }, [graphData.nodes]);

  /* 渲染图边 */
  const renderGraphEdges = useMemo(() => {
    return graphData.edges.map((edge) => (
      <div
        key={edge.id}
        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-violet-500/10 text-violet-600"
      >
        <span className="text-[12px]">
          {CHANNEL_NAMES[edge.source] || edge.source}
        </span>
        <span className="text-[12px]">→</span>
        <span className="text-[12px]">{edge.label || '绑定'}</span>
        <span className="text-[12px]">→</span>
        <span className="text-[12px]">{edge.target}</span>
      </div>
    ));
  }, [graphData.edges]);

  return (
    <PageContainer>
      <ContentWrapper>
        {/* 头部区域 */}
        <HeaderSection>
          <TitleSection>
            <PageTitle>消息路由</PageTitle>
            <PageDescription>管理 Agent 与 Channel 的消息路由绑定</PageDescription>
          </TitleSection>
          <ActionButtonsContainer>
            <RefreshButton onClick={() => void handleRefresh()}>
              <ReloadOutlined style={{ fontSize: 14 }} />
              刷新
            </RefreshButton>
            <AddButton onClick={() => setShowTestPanel(true)}>
              <PlusOutlined style={{ fontSize: 14 }} />
              测试路由
            </AddButton>
          </ActionButtonsContainer>
        </HeaderSection>

        {/* 统计卡片 */}
        <StatsContainer>
          <StatCard $color="hsl(263, 70%, 50%)">
            <StatLabel>总规则数</StatLabel>
            <StatValue $color="hsl(263, 70%, 50%)">{stats.totalBindings}</StatValue>
          </StatCard>
          <StatCard $color="hsl(160, 84%, 39%)">
            <StatLabel>已启用</StatLabel>
            <StatValue $color="hsl(160, 84%, 39%)">{stats.enabledBindings}</StatValue>
          </StatCard>
          <StatCard $color="hsl(var(--destructive))">
            <StatLabel>已禁用</StatLabel>
            <StatValue $color="hsl(var(--destructive))">{stats.disabledBindings}</StatValue>
          </StatCard>
        </StatsContainer>

        {/* 主内容区域 */}
        <MainContent>
          {/* 路由图 */}
          <GraphSection>
            <GraphHeader>
              <GraphTitle>路由关系图</GraphTitle>
            </GraphHeader>
            <GraphContent>
              {graphData.nodes.length === 0 ? (
                <EmptyState>
                  <ApiOutlined style={{ fontSize: 48, color: 'hsl(var(--muted-foreground))' }} />
                  <EmptyText>暂无路由数据</EmptyText>
                </EmptyState>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">{renderGraphNodes}</div>
                  <div className="flex flex-wrap gap-2">{renderGraphEdges}</div>
                </div>
              )}
            </GraphContent>
          </GraphSection>

          {/* 规则列表 */}
          <RulesSection>
            <RulesHeader>
              <RulesTitle>绑定规则 ({bindings.length})</RulesTitle>
            </RulesHeader>
            <RulesContent>
              {loading && bindings.length === 0 ? (
                <LoadingContainer>
                  <LoadingSpinner size="lg" />
                </LoadingContainer>
              ) : bindings.length === 0 ? (
                <EmptyState>
                  <ApiOutlined style={{ fontSize: 48, color: 'hsl(var(--muted-foreground))' }} />
                  <EmptyText>暂无绑定规则</EmptyText>
                </EmptyState>
              ) : (
                bindings.map((binding) => (
                  <RuleCard
                    key={binding.id}
                    $enabled={binding.enabled}
                    $selected={selectedBinding?.id === binding.id}
                    onClick={() => selectBinding(binding)}
                    role="button"
                    tabIndex={0}
                    aria-label={`${getAgentName(binding.agentId)} 到 ${CHANNEL_NAMES[binding.channel] || binding.channel} 的绑定规则, ${binding.enabled ? '已启用' : '已禁用'}`}
                    aria-pressed={selectedBinding?.id === binding.id}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        selectBinding(binding);
                      }
                    }}
                  >
                    <RuleInfo>
                      <RuleName>
                        {getAgentName(binding.agentId)} → {CHANNEL_NAMES[binding.channel] || binding.channel}
                      </RuleName>
                      <RuleDescription>{binding.comment || '无描述'}</RuleDescription>
                      <RuleMeta>
                        <MetaTag $variant={binding.enabled ? 'success' : 'warning'}>
                          {binding.enabled ? (
                            <CheckCircleOutlined style={{ fontSize: 10 }} />
                          ) : (
                            <CloseCircleOutlined style={{ fontSize: 10 }} />
                          )}
                          {binding.enabled ? '已启用' : '已禁用'}
                        </MetaTag>
                        {binding.accountId && (
                          <MetaTag>账号: {binding.accountId}</MetaTag>
                        )}
                        {binding.priority !== undefined && (
                          <MetaTag>优先级: {binding.priority}</MetaTag>
                        )}
                      </RuleMeta>
                    </RuleInfo>
                    <SwitchContainer>
                      <ToggleSwitch
                        $checked={binding.enabled}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleToggle(binding.id, !binding.enabled);
                        }}
                        role="switch"
                        aria-checked={binding.enabled}
                        aria-label={`切换规则状态`}
                        tabIndex={0}
                      />
                    </SwitchContainer>
                    <ActionButton
                      $variant="danger"
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeleteConfirm({
                          open: true,
                          bindingId: binding.id,
                          bindingName: `${getAgentName(binding.agentId)} → ${CHANNEL_NAMES[binding.channel] || binding.channel}`,
                        });
                      }}
                      aria-label={`删除 ${getAgentName(binding.agentId)} 到 ${CHANNEL_NAMES[binding.channel] || binding.channel} 的绑定规则`}
                      title="删除"
                    >
                      <DeleteOutlined style={{ fontSize: 14 }} />
                    </ActionButton>
                  </RuleCard>
                ))
              )}
            </RulesContent>
          </RulesSection>
        </MainContent>

        {/* 测试面板 */}
        {showTestPanel && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="test-dialog-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setShowTestPanel(false);
                clearTestResult();
              }
            }}
          >
            <div className="w-[480px] bg-card rounded-2xl p-6 shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <h3 id="test-dialog-title" className="text-[16px] font-semibold text-foreground">
                  测试路由匹配
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowTestPanel(false);
                    clearTestResult();
                  }}
                  aria-label="关闭测试面板"
                  className="text-muted-foreground hover:text-foreground"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="test-channel-select"
                    className="text-[13px] font-medium text-foreground mb-1 block"
                  >
                    渠道类型
                  </label>
                  <Select
                    id="test-channel-select"
                    value={testParams.channel}
                    onChange={(value: unknown) =>
                      setTestParams({ ...testParams, channel: value as string })
                    }
                    placeholder="选择渠道"
                    style={{ width: '100%' }}
                    options={Object.entries(CHANNEL_NAMES).map(([key, name]) => ({
                      label: name,
                      value: key,
                    }))}
                  />
                </div>

                <div>
                  <label
                    htmlFor="test-account-id-input"
                    className="text-[13px] font-medium text-foreground mb-1 block"
                  >
                    账号 ID（可选）
                  </label>
                  <Input
                    id="test-account-id-input"
                    value={testParams.accountId || ''}
                    onChange={(event) =>
                      setTestParams({ ...testParams, accountId: event.target.value || undefined })
                    }
                    placeholder="输入账号 ID"
                  />
                </div>

                <div>
                  <label
                    htmlFor="test-peer-id-input"
                    className="text-[13px] font-medium text-foreground mb-1 block"
                  >
                    Peer ID（可选）
                  </label>
                  <Input
                    id="test-peer-id-input"
                    value={testParams.peerId || ''}
                    onChange={(event) =>
                      setTestParams({ ...testParams, peerId: event.target.value || undefined })
                    }
                    placeholder="输入 Peer ID"
                  />
                </div>

                {testResult && (
                  <div className="p-4 rounded-xl bg-muted" role="status" aria-live="polite">
                    <p className="text-[13px] font-medium text-foreground mb-2">测试结果</p>
                    {testResult.matched ? (
                      <div className="space-y-1">
                        <p className="text-[13px] text-emerald-600">
                          ✓ 匹配成功
                        </p>
                        <p className="text-[12px] text-muted-foreground">
                          Agent: {testResult.agentName || testResult.agentId}
                        </p>
                        {testResult.matchReason && (
                          <p className="text-[12px] text-muted-foreground">
                            原因: {testResult.matchReason}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[13px] text-destructive">
                        ✗ 未找到匹配的规则
                      </p>
                    )}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setShowTestPanel(false);
                      clearTestResult();
                    }}
                  >
                    关闭
                  </Button>
                  <Button
                    variant="default"
                    onClick={() => void handleTest()}
                    disabled={!testParams.channel || testLoading}
                    aria-busy={testLoading}
                  >
                    {testLoading ? '测试中...' : '测试'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </ContentWrapper>

      {/* 删除确认对话框 */}
      <ConfirmDialog
        open={deleteConfirm.open}
        title="删除绑定规则"
        message={`确定要删除绑定规则 "${deleteConfirm.bindingName || ''}" 吗？此操作不可撤销。`}
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (deleteConfirm.bindingId) {
            void handleDelete(deleteConfirm.bindingId);
          }
        }}
        onCancel={() => setDeleteConfirm({ open: false })}
      />
    </PageContainer>
  );
}
