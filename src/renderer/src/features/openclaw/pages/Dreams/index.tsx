import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOutlined,
  BulbOutlined,
  CheckCircleOutlined,
  ClearOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  ReloadOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { FeedbackState } from '../../components/common/FeedbackState';
import { useGatewayStore } from '../../stores/gateway';
import {
  useDreamDiary,
  useDreamingAction,
  useDreamingStatus,
  useDreamingToggle,
  type DreamAction,
} from '../../apis/dreaming';
import { useMessage } from '../../../../hooks/useMessage';
import type { DreamDiary, DreamingStatus } from '../../types/dreaming';
import {
  ActionGrid,
  ContentScrollArea,
  ContentWrapper,
  DiaryCard,
  DiaryContent,
  DiaryHeader,
  DiaryMeta,
  ErrorAlert,
  GatewayWarning,
  HeaderActions,
  HeaderSection,
  MainTitle,
  PageContainer,
  PhaseBadge,
  SectionGrid,
  SectionTitle,
  StatCard,
  StatLabel,
  StatsGrid,
  StatValue,
  SubTitle,
  ToggleCard,
  ToggleContent,
  ToggleMeta,
} from './DreamsStyles';

interface StatusResponse {
  success: boolean;
  data?: DreamingStatus;
  error?: string;
}

interface DiaryResponse {
  success: boolean;
  data?: DreamDiary;
  error?: string;
}

interface ToggleResponse {
  success: boolean;
  data?: {
    enabled: boolean;
  };
  error?: string;
}

interface PendingAction {
  action: DreamAction;
  title: string;
  message: string;
  destructive?: boolean;
}

const ACTION_LABELS: Record<DreamAction, string> = {
  backfill: '补全日记',
  dedupe: '去重日记',
  repair: '修复产物',
  resetDiary: '重置日记',
  resetGrounded: '清空短期记忆',
};

const ACTION_CONFIRMATIONS: Record<DreamAction, PendingAction> = {
  backfill: {
    action: 'backfill',
    title: '补全梦境日记',
    message: '将根据现有记忆信号补写缺失的梦境日记条目。',
  },
  dedupe: {
    action: 'dedupe',
    title: '去重梦境日记',
    message: '将清理重复的梦境日记条目，保留可用内容。',
  },
  repair: {
    action: 'repair',
    title: '修复梦境产物',
    message: '将尝试修复梦境系统相关的日记和索引产物。',
  },
  resetDiary: {
    action: 'resetDiary',
    title: '重置梦境日记',
    message: '将清空当前梦境日记内容，此操作不可撤销。',
    destructive: true,
  },
  resetGrounded: {
    action: 'resetGrounded',
    title: '清空短期记忆',
    message: '将清空 grounded short-term 记忆，此操作不可撤销。',
    destructive: true,
  },
};

function getErrorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  return '请求失败，请稍后重试';
}

function getStatusData(response: StatusResponse): DreamingStatus {
  if (!response.success) {
    throw new Error(response.error || '获取梦境状态失败');
  }
  return response.data ?? { enabled: false };
}

function getDiaryData(response: DiaryResponse): DreamDiary {
  if (!response.success) {
    throw new Error(response.error || '获取梦境日记失败');
  }
  return (
    response.data ?? {
      agentId: 'default',
      found: false,
      path: '',
    }
  );
}

function formatDateTime(value?: string | number): string {
  if (!value) return '—';
  const timestamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return String(value);
  return new Date(timestamp).toLocaleString();
}

function formatPhase(value?: string): string {
  if (value === 'light') return '浅睡';
  if (value === 'deep') return '深睡';
  if (value === 'rem') return 'REM';
  return '未运行';
}

function getDiaryPreview(content?: string): string {
  if (!content?.trim()) return '暂无梦境日记内容。';
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 18)
    .join('\n');
}

function getStats(status: DreamingStatus) {
  return (
    status.stats ?? {
      shortTermCount: 0,
      recallSignalCount: 0,
      dailySignalCount: 0,
      totalSignalCount: 0,
      phaseSignalCount: 0,
      lightPhaseHitCount: 0,
      remPhaseHitCount: 0,
      promotedTotal: 0,
      promotedToday: 0,
    }
  );
}

export function Dreams() {
  const { success, error } = useMessage();
  const gatewayStatus = useGatewayStore((state) => state.status);
  const isGatewayRunning = gatewayStatus.state === 'running';
  const [statusState] = useDreamingStatus();
  const [diaryState] = useDreamDiary();
  const [, toggleFetch] = useDreamingToggle();
  const [, actionFetch] = useDreamingAction();
  const requestRefs = useRef({ toggleFetch, actionFetch });
  requestRefs.current = { toggleFetch, actionFetch };

  const [status, setStatus] = useState<DreamingStatus | null>(null);
  const [diary, setDiary] = useState<DreamDiary | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [runningAction, setRunningAction] = useState<DreamAction | null>(null);
  const [toggling, setToggling] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );

  const busy = loading || runningAction !== null || toggling;
  const stats = useMemo(() => getStats(status ?? { enabled: false }), [status]);
  const diaryPreview = useMemo(
    () => getDiaryPreview(diary?.content),
    [diary?.content],
  );

  const refreshData = useCallback(() => {
    if (!isGatewayRunning) {
      setLoading(false);
      setStatus(null);
      setDiary(null);
      return;
    }

    setLoading(Boolean(statusState.loading || diaryState.loading));
    setPageError(null);
    try {
      setStatus(
        statusState.data
          ? getStatusData(statusState.data as unknown as StatusResponse)
          : { enabled: false },
      );
      setDiary(
        diaryState.data
          ? getDiaryData(diaryState.data as unknown as DiaryResponse)
          : null,
      );
    } catch (err) {
      setPageError(getErrorMessage(err));
    }
  }, [
    diaryState.data,
    diaryState.loading,
    isGatewayRunning,
    statusState.data,
    statusState.loading,
  ]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const handleToggle = useCallback(
    async (checked: boolean) => {
      setToggling(true);
      setPageError(null);
      try {
        const response = await requestRefs.current.toggleFetch({
          data: { enabled: checked },
        });
        const result = response.data as unknown as ToggleResponse;
        if (!result.success) {
          throw new Error(result.error || '切换梦境系统失败');
        }
        setStatus((current) => ({
          ...(current ?? { enabled: checked }),
          enabled: checked,
        }));
        success(checked ? '梦境系统已启用' : '梦境系统已禁用');
        refreshData();
      } catch (err) {
        const message = getErrorMessage(err);
        setPageError(message);
        error(message);
      } finally {
        setToggling(false);
      }
    },
    [error, refreshData, success],
  );

  const handleRunAction = useCallback(
    async (action: DreamAction) => {
      setRunningAction(action);
      setPageError(null);
      try {
        const response = await requestRefs.current.actionFetch({
          data: { action },
        });
        if (!response.data.success) {
          throw new Error(
            response.data.error || `${ACTION_LABELS[action]}失败`,
          );
        }
        success(`${ACTION_LABELS[action]}已完成`);
        refreshData();
      } catch (err) {
        const message = getErrorMessage(err);
        setPageError(message);
        error(message);
      } finally {
        setRunningAction(null);
        setPendingAction(null);
      }
    },
    [error, refreshData, success],
  );

  const handleRequestAction = useCallback((action: DreamAction) => {
    setPendingAction(ACTION_CONFIRMATIONS[action]);
  }, []);

  const handleConfirmAction = useCallback(async () => {
    if (!pendingAction) return;
    await handleRunAction(pendingAction.action);
  }, [handleRunAction, pendingAction]);

  const handleCancelAction = useCallback(() => {
    setPendingAction(null);
  }, []);

  return (
    <PageContainer>
      <ContentWrapper>
        <HeaderSection>
          <div>
            <MainTitle>梦境</MainTitle>
            <SubTitle>查看 memory-core 的梦境状态、日记与维护操作</SubTitle>
          </div>
          <HeaderActions>
            <Button
              variant="outline"
              onClick={() => refreshData()}
              disabled={!isGatewayRunning || busy}
            >
              <ReloadOutlined aria-hidden="true" />
              刷新
            </Button>
          </HeaderActions>
        </HeaderSection>

        <ContentScrollArea>
          {!isGatewayRunning && (
            <GatewayWarning>
              <ExclamationCircleOutlined aria-hidden="true" />
              <span>Gateway 未运行，梦境状态暂不可用。</span>
            </GatewayWarning>
          )}

          {pageError && (
            <ErrorAlert>
              <ExclamationCircleOutlined aria-hidden="true" />
              <span>{pageError}</span>
            </ErrorAlert>
          )}

          {loading && !status && !diary ? (
            <FeedbackState
              state="loading"
              title="正在读取梦境状态"
              description="正在从 OpenClaw Gateway 获取 memory-core 状态。"
              action={<LoadingSpinner size="sm" />}
            />
          ) : (
            <>
              <ToggleCard>
                <ToggleContent>
                  <BulbOutlined />
                  <div>
                    <SectionTitle>梦境系统</SectionTitle>
                    <ToggleMeta>
                      {status?.enabled
                        ? '已启用，OpenClaw 会在调度周期内沉淀记忆。'
                        : '已禁用，可在此处启用 memory-core dreaming。'}
                    </ToggleMeta>
                  </div>
                </ToggleContent>
                <Switch
                  checked={Boolean(status?.enabled)}
                  onCheckedChange={handleToggle}
                  disabled={!isGatewayRunning || busy}
                />
              </ToggleCard>

              <StatsGrid>
                <StatCard>
                  <StatValue>{stats.shortTermCount}</StatValue>
                  <StatLabel>短期记忆</StatLabel>
                </StatCard>
                <StatCard>
                  <StatValue>{stats.totalSignalCount}</StatValue>
                  <StatLabel>总信号</StatLabel>
                </StatCard>
                <StatCard>
                  <StatValue>{stats.promotedTotal}</StatValue>
                  <StatLabel>已提升</StatLabel>
                </StatCard>
                <StatCard>
                  <StatValue>{stats.promotedToday}</StatValue>
                  <StatLabel>今日提升</StatLabel>
                </StatCard>
              </StatsGrid>

              <SectionGrid>
                <DiaryCard>
                  <DiaryHeader>
                    <div>
                      <SectionTitle>运行状态</SectionTitle>
                      <DiaryMeta>当前阶段与下一次梦境调度</DiaryMeta>
                    </div>
                    <PhaseBadge $enabled={Boolean(status?.enabled)}>
                      {formatPhase(status?.currentPhase)}
                    </PhaseBadge>
                  </DiaryHeader>
                  <DiaryContent>
                    <p>下次运行：{formatDateTime(status?.nextRunAt)}</p>
                    <p>最后提升：{formatDateTime(stats.lastPromotedAt)}</p>
                    <p>浅睡命中：{stats.lightPhaseHitCount}</p>
                    <p>REM 命中：{stats.remPhaseHitCount}</p>
                  </DiaryContent>
                </DiaryCard>

                <DiaryCard>
                  <DiaryHeader>
                    <div>
                      <SectionTitle>梦境日记</SectionTitle>
                      <DiaryMeta>
                        {diary?.found ? '已找到日记内容' : '尚未生成日记'}
                      </DiaryMeta>
                    </div>
                    <BookOutlined />
                  </DiaryHeader>
                  <DiaryContent as="pre">{diaryPreview}</DiaryContent>
                </DiaryCard>
              </SectionGrid>

              <DiaryCard>
                <DiaryHeader>
                  <div>
                    <SectionTitle>维护操作</SectionTitle>
                    <DiaryMeta>梦境维护能力，通过 Gateway RPC 执行。</DiaryMeta>
                  </div>
                  <ToolOutlined aria-hidden="true" />
                </DiaryHeader>
                <ActionGrid>
                  <Button
                    variant="outline"
                    disabled={!isGatewayRunning || busy}
                    onClick={() => handleRequestAction('backfill')}
                  >
                    <ClockCircleOutlined />
                    补全日记
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!isGatewayRunning || busy}
                    onClick={() => handleRequestAction('dedupe')}
                  >
                    <ClearOutlined />
                    去重日记
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!isGatewayRunning || busy}
                    onClick={() => handleRequestAction('repair')}
                  >
                    <CheckCircleOutlined aria-hidden="true" />
                    修复产物
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={!isGatewayRunning || busy}
                    onClick={() => handleRequestAction('resetDiary')}
                  >
                    <DeleteOutlined />
                    重置日记
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={!isGatewayRunning || busy}
                    onClick={() => handleRequestAction('resetGrounded')}
                  >
                    <DeleteOutlined aria-hidden="true" />
                    清空短期记忆
                  </Button>
                </ActionGrid>
                {runningAction && (
                  <ToggleMeta>
                    正在执行：{ACTION_LABELS[runningAction]}
                  </ToggleMeta>
                )}
              </DiaryCard>
            </>
          )}
        </ContentScrollArea>
      </ContentWrapper>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        message={pendingAction?.message ?? ''}
        confirmLabel="确认"
        cancelLabel="取消"
        variant={pendingAction?.destructive ? 'destructive' : 'default'}
        onConfirm={handleConfirmAction}
        onCancel={handleCancelAction}
      />
    </PageContainer>
  );
}
