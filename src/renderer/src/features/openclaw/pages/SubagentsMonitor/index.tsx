/**
 * 子智能体监控页面
 * 实时监控活跃的子智能体，展示调用关系图和统计信息
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReloadOutlined,
  StopOutlined,
  RobotOutlined,
  ClockCircleOutlined,
  ThunderboltOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  LoadingOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useSubagentsStore, useSubagentEventSubscription } from '../../stores/subagents';
import { useAgentsStore } from '../../stores/agents';
import { useMessage } from '../../../../hooks/useMessage';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { safeFormatDate } from '../../lib/utils';
import type { SubagentStatus } from '../../types/subagent';
import {
  useSubagentList,
  useSubagentStats,
  useSubagentTerminate,
  useSubagentTerminateAll,
  useSubagentSteer,
} from '../../apis/subagent';
import {
  PageContainer,
  ContentWrapper,
  HeaderSection,
  TitleSection,
  PageTitle,
  PageDescription,
  ActionButtonsContainer,
  RefreshButton,
  DangerButton,
  StatsContainer,
  StatCard,
  StatLabel,
  StatValue,
  MainContent,
  ListSection,
  ListHeader,
  ListTitle,
  ListContent,
  SubagentCard,
  StatusIconContainer,
  SubagentInfo,
  SubagentName,
  SubagentTask,
  SubagentMeta,
  MetaTag,
  ActionButton,
  DetailSection,
  DetailHeader,
  DetailTitle,
  DetailContent,
  InfoRow,
  InfoLabel,
  InfoValue,
  EmptyState,
  EmptyText,
  LoadingContainer,
} from './SubagentsMonitorStyles';

/* 状态图标映射 */
const STATUS_ICONS: Record<SubagentStatus, React.ReactNode> = {
  running: <LoadingOutlined style={{ fontSize: 18, color: 'hsl(263, 70%, 50%)' }} aria-label="运行中" />,
  completed: <CheckCircleOutlined style={{ fontSize: 18, color: 'hsl(160, 84%, 39%)' }} aria-label="已完成" />,
  failed: <CloseCircleOutlined style={{ fontSize: 18, color: 'hsl(var(--destructive))' }} aria-label="失败" />,
  timeout: <ClockCircleOutlined style={{ fontSize: 18, color: 'hsl(38, 92%, 50%)' }} aria-label="超时" />,
  cancelled: <StopOutlined style={{ fontSize: 18, color: 'hsl(var(--muted-foreground))' }} aria-label="已取消" />,
};

/* 状态文本映射 */
const STATUS_TEXT: Record<SubagentStatus, string> = {
  running: '运行中',
  completed: '已完成',
  failed: '失败',
  timeout: '超时',
  cancelled: '已取消',
};

/* 格式化时间（使用统一安全函数） */
const formatTime = (timestamp: number): string => {
  return safeFormatDate(timestamp, '-', (d) =>
    d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  );
};

/* 格式化持续时间 */
const formatDuration = (start?: number, end?: number): string => {
  if (!start) return '-';
  const endTime = end || Date.now();
  const duration = Math.floor((endTime - start) / 1000);
  if (duration < 60) return `${duration}秒`;
  if (duration < 3600) return `${Math.floor(duration / 60)}分${duration % 60}秒`;
  return `${Math.floor(duration / 3600)}小时${Math.floor((duration % 3600) / 60)}分`;
};

/* 格式化 Token 数量 */
const formatTokens = (count: number): string => {
  if (count < 1000) return count.toString();
  if (count < 1000000) return `${(count / 1000).toFixed(1)}K`;
  return `${(count / 1000000).toFixed(2)}M`;
};

export function SubagentsMonitor() {
  const { success, error } = useMessage();
  const {
    subagents,
    stats,
    loading,
    selectedSubagent,
    selectSubagent,
    autoRefresh,
    setSubagents,
    setStats,
    setLoading,
  } = useSubagentsStore();
  const { agents } = useAgentsStore();
  const { subscribe } = useSubagentEventSubscription();

  /* 自动获取子智能体列表 */
  const [listResponse, listRefetch] = useSubagentList();
  /* 自动获取统计信息 */
  const [statsResponse, statsRefetch] = useSubagentStats();
  /* 终止子智能体（手动） */
  const [, terminateFetch] = useSubagentTerminate();
  /* 终止全部子智能体（手动） */
  const [, terminateAllFetch] = useSubagentTerminateAll();
  /* 引导子智能体（手动） */
  const [, steerFetch] = useSubagentSteer();

  /* 请求函数的 ref，用于 useEffect 和回调中调用 */
  const listRefetchRef = useRef(listRefetch);
  listRefetchRef.current = listRefetch;
  const statsRefetchRef = useRef(statsRefetch);
  statsRefetchRef.current = statsRefetch;
  const terminateFetchRef = useRef(terminateFetch);
  terminateFetchRef.current = terminateFetch;
  const terminateAllFetchRef = useRef(terminateAllFetch);
  terminateAllFetchRef.current = terminateAllFetch;
  const steerFetchRef = useRef(steerFetch);
  steerFetchRef.current = steerFetch;

  const [steerMessage, setSteerMessage] = useState('');
  const [steerLoading, setSteerLoading] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    type: 'terminate' | 'terminateAll';
    targetId?: string;
  }>({ open: false, type: 'terminate' });

  /* 同步列表数据到 store */
  useEffect(() => {
    if (listResponse?.data?.subagents) {
      setSubagents(listResponse.data.subagents);
    }
    if (listResponse?.loading !== undefined) {
      setLoading(listResponse.loading);
    }
  }, [listResponse, setSubagents, setLoading]);

  /* 同步统计数据到 store */
  useEffect(() => {
    if (statsResponse?.data?.stats) {
      setStats(statsResponse.data.stats);
    }
  }, [statsResponse, setStats]);

  /* subscribe 函数的 ref，避免 useEffect 依赖不稳定的函数引用 */
  const subscribeRef = useRef(subscribe);
  subscribeRef.current = subscribe;

  /* 订阅事件（仅挂载时执行一次） */
  useEffect(() => {
    const unsubscribe = subscribeRef.current();
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  /* 自动刷新 */
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      void listRefetchRef.current();
      void statsRefetchRef.current();
    }, 5000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  /* 手动刷新 */
  const handleRefresh = useCallback(() => {
    void listRefetchRef.current();
    void statsRefetchRef.current();
  }, []);

  /* 获取 Agent 名称 */
  const getAgentName = useCallback(
    (agentId: string): string => {
      const agent = agents.find((a) => a.id === agentId);
      return agent?.name || agentId;
    },
    [agents],
  );

  /* 处理终止 */
  const handleTerminate = useCallback(
    async (runId: string) => {
      try {
        await terminateFetchRef.current({ data: { runId } });
        success('子智能体已终止');
        setConfirmDialog({ open: false, type: 'terminate' });
        void listRefetchRef.current();
        void statsRefetchRef.current();
      } catch (err) {
        error(`终止失败: ${String(err)}`);
      }
    },
    [success, error],
  );

  /* 处理终止全部 */
  const handleTerminateAll = useCallback(async () => {
    try {
      await terminateAllFetchRef.current({ data: {} });
      success('所有子智能体已终止');
      setConfirmDialog({ open: false, type: 'terminateAll' });
      void listRefetchRef.current();
      void statsRefetchRef.current();
    } catch (err) {
      error(`终止失败: ${String(err)}`);
    }
  }, [success, error]);

  /* 处理引导 */
  const handleSteer = useCallback(async () => {
    if (!selectedSubagent || !steerMessage.trim()) return;
    setSteerLoading(true);
    try {
      await steerFetchRef.current({
        data: { runId: selectedSubagent.runId, message: steerMessage.trim() },
      });
      success('引导消息已发送');
      setSteerMessage('');
    } catch (err) {
      error(`发送失败: ${String(err)}`);
    } finally {
      setSteerLoading(false);
    }
  }, [selectedSubagent, steerMessage, success, error]);

  /* 运行中的子智能体数量 */
  const runningCount = useMemo(
    () => subagents.filter((s) => s.status === 'running').length,
    [subagents],
  );

  return (
    <PageContainer>
      <ContentWrapper>
        {/* 头部区域 */}
        <HeaderSection>
          <TitleSection>
            <PageTitle>子智能体监控</PageTitle>
            <PageDescription>实时监控活跃的子智能体和调用关系</PageDescription>
          </TitleSection>
          <ActionButtonsContainer>
            <RefreshButton onClick={handleRefresh}>
              <ReloadOutlined style={{ fontSize: 14 }} />
              刷新
            </RefreshButton>
            {runningCount > 0 && (
              <DangerButton 
                onClick={() => setConfirmDialog({ open: true, type: 'terminateAll' })}
              >
                <StopOutlined style={{ fontSize: 14 }} />
                终止全部
              </DangerButton>
            )}
          </ActionButtonsContainer>
        </HeaderSection>

        {/* 统计卡片 */}
        <StatsContainer>
          <StatCard $color="hsl(263, 70%, 50%)">
            <StatLabel>活跃数</StatLabel>
            <StatValue $color="hsl(263, 70%, 50%)">{stats.totalActive}</StatValue>
          </StatCard>
          <StatCard $color="hsl(160, 84%, 39%)">
            <StatLabel>今日调用</StatLabel>
            <StatValue $color="hsl(160, 84%, 39%)">{stats.todaySpawned}</StatValue>
          </StatCard>
          <StatCard $color="hsl(var(--destructive))">
            <StatLabel>今日失败</StatLabel>
            <StatValue $color="hsl(var(--destructive))">{stats.todayFailed}</StatValue>
          </StatCard>
          <StatCard>
            <StatLabel>总 Token</StatLabel>
            <StatValue>{formatTokens(stats.totalTokenUsage.total)}</StatValue>
          </StatCard>
        </StatsContainer>

        {/* 主内容区域 */}
        <MainContent>
          {/* 子智能体列表 */}
          <ListSection>
            <ListHeader>
              <ListTitle>活跃子智能体 ({subagents.length})</ListTitle>
            </ListHeader>
            <ListContent>
              {loading && subagents.length === 0 ? (
                <LoadingContainer>
                  <LoadingSpinner size="lg" />
                </LoadingContainer>
              ) : subagents.length === 0 ? (
                <EmptyState>
                  <RobotOutlined style={{ fontSize: 48, color: 'hsl(var(--muted-foreground))' }} />
                  <EmptyText>暂无活跃的子智能体</EmptyText>
                </EmptyState>
              ) : (
                subagents.map((subagent) => (
                  <SubagentCard
                    key={subagent.runId}
                    $status={subagent.status}
                    $selected={selectedSubagent?.runId === subagent.runId}
                    onClick={() => selectSubagent(subagent)}
                    role="button"
                    tabIndex={0}
                    aria-label={`子智能体 ${subagent.label || getAgentName(subagent.childAgentId)}, 状态: ${STATUS_TEXT[subagent.status]}`}
                    aria-pressed={selectedSubagent?.runId === subagent.runId}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        selectSubagent(subagent);
                      }
                    }}
                  >
                    <StatusIconContainer $status={subagent.status}>
                      {STATUS_ICONS[subagent.status]}
                    </StatusIconContainer>
                    <SubagentInfo>
                      <SubagentName>
                        {subagent.label || getAgentName(subagent.childAgentId)}
                      </SubagentName>
                      <SubagentTask>{subagent.task}</SubagentTask>
                      <SubagentMeta>
                        <MetaTag>
                          <RobotOutlined style={{ fontSize: 10 }} />
                          {getAgentName(subagent.parentAgentId)}
                        </MetaTag>
                        <MetaTag>
                          <ClockCircleOutlined style={{ fontSize: 10 }} />
                          {formatDuration(subagent.startedAt, subagent.completedAt)}
                        </MetaTag>
                        {subagent.tokenUsage && (
                          <MetaTag>
                            <ThunderboltOutlined style={{ fontSize: 10 }} />
                            {formatTokens(subagent.tokenUsage.total)}
                          </MetaTag>
                        )}
                      </SubagentMeta>
                    </SubagentInfo>
                    {subagent.status === 'running' && (
                      <ActionButton
                        $variant="danger"
                        onClick={(event) => {
                          event.stopPropagation();
                          setConfirmDialog({
                            open: true,
                            type: 'terminate',
                            targetId: subagent.runId,
                          });
                        }}
                        aria-label={`终止 ${subagent.label || getAgentName(subagent.childAgentId)}`}
                        title="终止"
                      >
                        <StopOutlined style={{ fontSize: 14 }} />
                      </ActionButton>
                    )}
                  </SubagentCard>
                ))
              )}
            </ListContent>
          </ListSection>

          {/* 详情面板 */}
          <DetailSection>
            <DetailHeader>
              <DetailTitle>
                {selectedSubagent ? '子智能体详情' : '选择子智能体查看详情'}
              </DetailTitle>
            </DetailHeader>
            <DetailContent>
              {selectedSubagent ? (
                <>
                  <InfoRow>
                    <InfoLabel>运行 ID</InfoLabel>
                    <InfoValue>{selectedSubagent.runId}</InfoValue>
                  </InfoRow>
                  <InfoRow>
                    <InfoLabel>状态</InfoLabel>
                    <InfoValue>{STATUS_TEXT[selectedSubagent.status]}</InfoValue>
                  </InfoRow>
                  <InfoRow>
                    <InfoLabel>父智能体</InfoLabel>
                    <InfoValue>{getAgentName(selectedSubagent.parentAgentId)}</InfoValue>
                  </InfoRow>
                  <InfoRow>
                    <InfoLabel>子智能体</InfoLabel>
                    <InfoValue>{getAgentName(selectedSubagent.childAgentId)}</InfoValue>
                  </InfoRow>
                  <InfoRow>
                    <InfoLabel>任务</InfoLabel>
                    <InfoValue>{selectedSubagent.task}</InfoValue>
                  </InfoRow>
                  {selectedSubagent.model && (
                    <InfoRow>
                      <InfoLabel>模型</InfoLabel>
                      <InfoValue>{selectedSubagent.model}</InfoValue>
                    </InfoRow>
                  )}
                  <InfoRow>
                    <InfoLabel>创建时间</InfoLabel>
                    <InfoValue>{formatTime(selectedSubagent.createdAt)}</InfoValue>
                  </InfoRow>
                  {selectedSubagent.startedAt && (
                    <InfoRow>
                      <InfoLabel>开始时间</InfoLabel>
                      <InfoValue>{formatTime(selectedSubagent.startedAt)}</InfoValue>
                    </InfoRow>
                  )}
                  {selectedSubagent.completedAt && (
                    <InfoRow>
                      <InfoLabel>完成时间</InfoLabel>
                      <InfoValue>{formatTime(selectedSubagent.completedAt)}</InfoValue>
                    </InfoRow>
                  )}
                  <InfoRow>
                    <InfoLabel>持续时间</InfoLabel>
                    <InfoValue>
                      {formatDuration(selectedSubagent.startedAt, selectedSubagent.completedAt)}
                    </InfoValue>
                  </InfoRow>
                  {selectedSubagent.tokenUsage && (
                    <>
                      <InfoRow>
                        <InfoLabel>输入 Token</InfoLabel>
                        <InfoValue>{formatTokens(selectedSubagent.tokenUsage.input)}</InfoValue>
                      </InfoRow>
                      <InfoRow>
                        <InfoLabel>输出 Token</InfoLabel>
                        <InfoValue>{formatTokens(selectedSubagent.tokenUsage.output)}</InfoValue>
                      </InfoRow>
                      <InfoRow>
                        <InfoLabel>缓存 Token</InfoLabel>
                        <InfoValue>{formatTokens(selectedSubagent.tokenUsage.cache)}</InfoValue>
                      </InfoRow>
                    </>
                  )}
                  {selectedSubagent.error && (
                    <InfoRow>
                      <InfoLabel>错误信息</InfoLabel>
                      <InfoValue $error>{selectedSubagent.error}</InfoValue>
                    </InfoRow>
                  )}
                  {selectedSubagent.result && (
                    <InfoRow>
                      <InfoLabel>执行结果</InfoLabel>
                      <InfoValue>{selectedSubagent.result}</InfoValue>
                    </InfoRow>
                  )}

                  {/* 引导输入 */}
                  {selectedSubagent.status === 'running' && (
                    <div className="mt-6 pt-4 border-t border-border">
                      <label 
                        htmlFor="steer-message-input" 
                        className="text-[14px] text-foreground/80 font-bold mb-2 block"
                      >
                        引导消息
                      </label>
                      <div className="flex gap-2">
                        <Input
                          id="steer-message-input"
                          value={steerMessage}
                          onChange={(event) => setSteerMessage(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              void handleSteer();
                            }
                          }}
                          placeholder="输入引导消息..."
                          aria-describedby="steer-message-hint"
                        />
                        <Button
                          variant="default"
                          onClick={() => void handleSteer()}
                          disabled={!steerMessage.trim() || steerLoading}
                          aria-label="发送引导消息"
                          aria-busy={steerLoading}
                        >
                          {steerLoading ? (
                            <LoadingOutlined style={{ fontSize: 14 }} className="animate-spin" />
                          ) : (
                            <SendOutlined style={{ fontSize: 14 }} />
                          )}
                        </Button>
                      </div>
                      <p id="steer-message-hint" className="sr-only">
                        输入引导消息后按回车或点击发送按钮
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <EmptyState>
                  <RobotOutlined style={{ fontSize: 48, color: 'hsl(var(--muted-foreground))' }} />
                  <EmptyText>点击左侧子智能体查看详情</EmptyText>
                </EmptyState>
              )}
            </DetailContent>
          </DetailSection>
        </MainContent>
      </ContentWrapper>

      {/* 确认对话框 */}
      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.type === 'terminateAll' ? '终止所有子智能体' : '终止子智能体'}
        message={
          confirmDialog.type === 'terminateAll'
            ? '确定要终止所有运行中的子智能体吗？此操作不可撤销。'
            : '确定要终止该子智能体吗？此操作不可撤销。'
        }
        confirmLabel="确认终止"
        cancelLabel="取消"
        variant="destructive"
        onConfirm={() => {
          if (confirmDialog.type === 'terminateAll') {
            void handleTerminateAll();
          } else if (confirmDialog.targetId) {
            void handleTerminate(confirmDialog.targetId);
          }
        }}
        onCancel={() => setConfirmDialog({ open: false, type: 'terminate' })}
      />
    </PageContainer>
  );
}
