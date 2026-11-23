/**
 * Models Page
 * 配置 AI 提供商和查看用量统计
 */
import { useEffect, useReducer, useRef, useState, useMemo, useCallback } from 'react';
import { LeftOutlined, RightOutlined, DownloadOutlined } from '@ant-design/icons';
import { Button } from '../../components/ui/button';
import { useGatewayStore } from '../../stores/gateway';
import { useSettingsStore } from '../../stores/settings';
import { useRequest } from '../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { ProvidersSettings } from '../../components/settings/ProvidersSettings';
import { ModelAccountPanel } from '../../components/settings/modelAccount/ModelAccountPanel';
import { FeedbackState } from '../../components/common/FeedbackState';
import { UsageContentPopup } from './components';
import {
  filterUsageHistoryByWindow,
  groupUsageHistory,
  resolveStableUsageHistory,
  resolveVisibleUsageHistory,
  type UsageGroupBy,
  type UsageHistoryEntry,
  type UsageWindow,
} from './usage-history';

const DEFAULT_USAGE_FETCH_MAX_ATTEMPTS = 2;
const WINDOWS_USAGE_FETCH_MAX_ATTEMPTS = 3;
const USAGE_FETCH_RETRY_DELAY_MS = 1500;
const USAGE_AUTO_REFRESH_INTERVAL_MS = 15_000;

/** 隐藏的使用量来源 */
const HIDDEN_USAGE_SOURCES = new Set([
  'gateway-injected',
  'delivery-mirror',
]);

/** 判断是否为隐藏的使用量来源 */
function isHiddenUsageSource(source?: string): boolean {
  if (!source) return false;
  const normalizedSource = source.trim().toLowerCase();
  return (
    HIDDEN_USAGE_SOURCES.has(normalizedSource)
    || normalizedSource.includes('gateway-injected')
    || normalizedSource.includes('delivery-mirror')
  );
}

/** 格式化使用量来源，隐藏特定来源 */
function formatUsageSource(source?: string): string | undefined {
  if (!source) return undefined;
  if (isHiddenUsageSource(source)) {
    return undefined;
  }
  return source;
}

/** 判断是否应该隐藏使用量条目 */
function shouldHideUsageEntry(entry: UsageHistoryEntry): boolean {
  return (
    isHiddenUsageSource(entry.provider)
    || isHiddenUsageSource(entry.model)
  );
}

/** 获取使用量总数的样式类 */
function getUsageTotalClass(entry: UsageHistoryEntry): string {
  if (entry.usageStatus === 'error') {
    return 'font-bold text-[15px] text-red-500 dark:text-red-400';
  }
  if (entry.usageStatus === 'missing') {
    return 'font-bold text-[15px] text-muted-foreground';
  }
  return 'font-bold text-[15px]';
}

/** 格式化使用量总数显示 */
function formatUsageTotal(entry: UsageHistoryEntry): string {
  if (entry.usageStatus === 'error') return '✕';
  if (entry.usageStatus === 'missing') return '—';
  return formatTokenCount(entry.totalTokens);
}

export function Models() {
  const gatewayStatus = useGatewayStore((state) => state.status);
  const devModeUnlocked = useSettingsStore((state) => state.devModeUnlocked);
  const isGatewayRunning = gatewayStatus.state === 'running';
  const usageFetchMaxAttempts =
    window.electron?.platform === 'win32'
      ? WINDOWS_USAGE_FETCH_MAX_ATTEMPTS
      : DEFAULT_USAGE_FETCH_MAX_ATTEMPTS;

  /* 使用量历史请求hook（手动触发） */
  const [, usageHistoryFetch] = useRequest<UsageHistoryEntry[]>({
    url: NodeIPCServerUrl.OpenClawUsageRecentTokenHistory,
    method: 'post',
  }, { manual: true });
  /* 存储fetch函数引用 */
  const usageHistoryFetchRef = useRef(usageHistoryFetch);
  usageHistoryFetchRef.current = usageHistoryFetch;

  const [usageGroupBy, setUsageGroupBy] = useState<UsageGroupBy>('model');
  const [usageWindow, setUsageWindow] = useState<UsageWindow>('7d');
  const [usagePage, setUsagePage] = useState(1);
  const [selectedUsageEntry, setSelectedUsageEntry] =
    useState<UsageHistoryEntry | null>(null);
  const [usageRefreshNonce, setUsageRefreshNonce] = useState(0);

  type FetchState = {
    status: 'idle' | 'loading' | 'done';
    data: UsageHistoryEntry[];
    stableData: UsageHistoryEntry[];
  };
  type FetchAction =
    | { type: 'start' }
    | { type: 'done'; data: UsageHistoryEntry[] }
    | { type: 'failed' }
    | { type: 'reset' };

  const [fetchState, dispatchFetch] = useReducer(
    (state: FetchState, action: FetchAction): FetchState => {
      switch (action.type) {
        case 'start':
          return { ...state, status: 'loading' };
        case 'done':
          return {
            status: 'done',
            data: action.data,
            stableData: resolveStableUsageHistory(state.stableData, action.data),
          };
        case 'failed':
          return { ...state, status: 'done' };
        case 'reset':
          return { status: 'idle', data: [], stableData: [] };
        default:
          return state;
      }
    },
    { status: 'idle' as const, data: [] as UsageHistoryEntry[], stableData: [] as UsageHistoryEntry[] },
  );

  const usageFetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const usageFetchGenerationRef = useRef(0);
  const usageFetchStatusRef = useRef<FetchState['status']>('idle');

  /* 同步加载状态到 ref */
  useEffect(() => {
    usageFetchStatusRef.current = fetchState.status;
  }, [fetchState.status]);

  /* 自动刷新逻辑：15秒定时刷新 + focus/visibility 事件触发 */
  useEffect(() => {
    if (!isGatewayRunning) {
      return;
    }

    const requestRefresh = () => {
      if (usageFetchStatusRef.current === 'loading') return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setUsageRefreshNonce((value) => value + 1);
    };

    const intervalId = window.setInterval(requestRefresh, USAGE_AUTO_REFRESH_INTERVAL_MS);
    const handleFocus = () => {
      requestRefresh();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestRefresh();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isGatewayRunning]);

  useEffect(() => {
    if (usageFetchTimerRef.current) {
      clearTimeout(usageFetchTimerRef.current);
      usageFetchTimerRef.current = null;
    }

    if (!isGatewayRunning) {
      dispatchFetch({ type: 'reset' });
      return;
    }

    dispatchFetch({ type: 'start' });
    const generation = usageFetchGenerationRef.current + 1;
    usageFetchGenerationRef.current = generation;

    /* 安全超时：如果获取周期在 30 秒后仍未解决，强制解决为 "done" 并返回空数据，避免无限加载 */
    const safetyTimeout = setTimeout(() => {
      if (usageFetchGenerationRef.current !== generation) return;
      dispatchFetch({ type: 'failed' });
    }, 30_000);

    const fetchUsageHistoryWithRetry = async (attempt: number) => {
      try {
        const response = await usageHistoryFetchRef.current();
        const entries = response.data;
        if (usageFetchGenerationRef.current !== generation) return;

        const normalized = Array.isArray(entries) ? entries : [];
        setUsagePage(1);

        if (normalized.length === 0 && attempt < usageFetchMaxAttempts) {
          usageFetchTimerRef.current = setTimeout(() => {
            void fetchUsageHistoryWithRetry(attempt + 1);
          }, USAGE_FETCH_RETRY_DELAY_MS);
        } else {
          dispatchFetch({ type: 'done', data: normalized });
        }
      } catch {
        if (usageFetchGenerationRef.current !== generation) return;
        if (attempt < usageFetchMaxAttempts) {
          usageFetchTimerRef.current = setTimeout(() => {
            void fetchUsageHistoryWithRetry(attempt + 1);
          }, USAGE_FETCH_RETRY_DELAY_MS);
          return;
        }
        dispatchFetch({ type: 'failed' });
      }
    };

    void fetchUsageHistoryWithRetry(1);

    return () => {
      clearTimeout(safetyTimeout);
      if (usageFetchTimerRef.current) {
        clearTimeout(usageFetchTimerRef.current);
        usageFetchTimerRef.current = null;
      }
    };
  }, [
    isGatewayRunning,
    gatewayStatus.connectedAt,
    gatewayStatus.pid,
    usageFetchMaxAttempts,
    usageRefreshNonce,
  ]);

  const usageHistory = isGatewayRunning
    ? fetchState.data.filter((entry) => !shouldHideUsageEntry(entry))
    : [];
  const stableUsageHistory = isGatewayRunning
    ? fetchState.stableData.filter((entry) => !shouldHideUsageEntry(entry))
    : [];
  const visibleUsageHistory = resolveVisibleUsageHistory(usageHistory, stableUsageHistory, {
    preferStableOnEmpty: isGatewayRunning && fetchState.status === 'loading',
  });
  const filteredUsageHistory = filterUsageHistoryByWindow(
    visibleUsageHistory,
    usageWindow,
  );
  const usageGroups = groupUsageHistory(filteredUsageHistory, usageGroupBy);
  const usagePageSize = 5;
  const usageTotalPages = Math.max(
    1,
    Math.ceil(filteredUsageHistory.length / usagePageSize),
  );
  const safeUsagePage = Math.min(usagePage, usageTotalPages);
  const pagedUsageHistory = filteredUsageHistory.slice(
    (safeUsagePage - 1) * usagePageSize,
    safeUsagePage * usagePageSize,
  );
  /* 计算概览指标 */
  const usageMetrics = useMemo(() => {
    if (filteredUsageHistory.length === 0) {
      return null;
    }
    const totalTokens = filteredUsageHistory.reduce((sum, e) => sum + e.totalTokens, 0);
    const totalInputTokens = filteredUsageHistory.reduce((sum, e) => sum + e.inputTokens, 0);
    const totalOutputTokens = filteredUsageHistory.reduce((sum, e) => sum + e.outputTokens, 0);
    const totalCacheRead = filteredUsageHistory.reduce((sum, e) => sum + e.cacheReadTokens, 0);
    const totalCacheWrite = filteredUsageHistory.reduce((sum, e) => sum + e.cacheWriteTokens, 0);
    const totalCost = filteredUsageHistory.reduce((sum, e) => sum + (e.costUsd ?? 0), 0);
    const cacheHitRate = totalTokens > 0
      ? ((totalCacheRead / totalTokens) * 100)
      : 0;
    const sessionSet = new Set(filteredUsageHistory.map((e) => e.sessionId));
    const avgTokensPerSession = sessionSet.size > 0
      ? totalTokens / sessionSet.size
      : 0;
    const errorCount = filteredUsageHistory.filter((e) => e.usageStatus === 'error').length;
    const errorRate = filteredUsageHistory.length > 0
      ? (errorCount / filteredUsageHistory.length) * 100
      : 0;
    return {
      totalTokens,
      totalInputTokens,
      totalOutputTokens,
      totalCacheRead,
      totalCacheWrite,
      totalCost,
      cacheHitRate,
      avgTokensPerSession,
      sessionCount: sessionSet.size,
      recordCount: filteredUsageHistory.length,
      errorRate,
    };
  }, [filteredUsageHistory]);

  /* 导出 CSV */
  const handleExportCsv = useCallback(() => {
    if (filteredUsageHistory.length === 0) return;
    const headers = [
      '时间', '模型', '提供商', 'Agent', '会话ID',
      '输入Token', '输出Token', '缓存读取', '缓存写入', '总Token', '费用(USD)',
    ];
    const rows = filteredUsageHistory.map((e) => [
      e.timestamp,
      e.model ?? '',
      e.provider ?? '',
      e.agentId ?? '',
      e.sessionId,
      String(e.inputTokens),
      String(e.outputTokens),
      String(e.cacheReadTokens),
      String(e.cacheWriteTokens),
      String(e.totalTokens),
      e.costUsd != null ? e.costUsd.toFixed(6) : '',
    ]);
    const csvContent = [
      headers.join(','),
      ...rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `usage-${usageWindow}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [filteredUsageHistory, usageWindow]);

  const usageLoading = isGatewayRunning && fetchState.status === 'loading' && visibleUsageHistory.length === 0;
  const usageRefreshing = isGatewayRunning && fetchState.status === 'loading' && visibleUsageHistory.length > 0;

  return (
    <div className="flex flex-col -m-6 dark:bg-background h-full min-h-[600px] overflow-hidden">
      <div className="w-full max-w-5xl mx-auto flex flex-col h-full p-10 pt-16">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between mb-12 shrink-0 gap-4">
          <div>
            <h1
              className="text-5xl md:text-6xl font-serif text-foreground mb-3 font-normal tracking-tight"
              style={{
                fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
              }}
            >
              模型
            </h1>
            <p className="text-[17px] text-foreground/70 font-medium">
              配置 AI 提供商和查看用量统计
            </p>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto pr-2 pb-10 min-h-0 -mr-2 space-y-12">
          {/* AI Providers Section */}
          <ProvidersSettings />

          {/* Model account 账户/目录 Section */}
          <ModelAccountPanel />

          {/* Token Usage History Section */}
          <div>
            <h2
              className="text-3xl font-serif text-foreground mb-6 font-normal tracking-tight"
              style={{
                fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
              }}
            >
              Token 使用历史
            </h2>
            <div>
              {usageLoading ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground bg-muted rounded-3xl border border-transparent border-dashed">
                  <FeedbackState state="loading" title="加载中..." />
                </div>
              ) : visibleUsageHistory.length === 0 ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground bg-muted rounded-3xl border border-transparent border-dashed">
                  <FeedbackState state="empty" title="暂无使用记录" />
                </div>
              ) : filteredUsageHistory.length === 0 ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground bg-muted rounded-3xl border border-transparent border-dashed">
                  <FeedbackState state="empty" title="所选时间范围内无记录" />
                </div>
              ) : (
                <div className="space-y-6">
                  {/* 概览指标卡片 */}
                  {usageMetrics && (
                    <UsageOverviewCards metrics={usageMetrics} />
                  )}

                  {/* 过滤器 + 导出按钮 */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex rounded-xl bg-transparent p-1 border border-border">
                        <Button
                          variant={
                            usageGroupBy === 'model' ? 'secondary' : 'ghost'
                          }
                          size="sm"
                          onClick={() => {
                            setUsageGroupBy('model');
                            setUsagePage(1);
                          }}
                          className={
                            usageGroupBy === 'model'
                              ? 'rounded-lg bg-muted text-foreground'
                              : 'rounded-lg text-muted-foreground'
                          }
                        >
                          按模型分组
                        </Button>
                        <Button
                          variant={
                            usageGroupBy === 'day' ? 'secondary' : 'ghost'
                          }
                          size="sm"
                          onClick={() => {
                            setUsageGroupBy('day');
                            setUsagePage(1);
                          }}
                          className={
                            usageGroupBy === 'day'
                              ? 'rounded-lg bg-muted text-foreground'
                              : 'rounded-lg text-muted-foreground'
                          }
                        >
                          按时间分组
                        </Button>
                      </div>
                      <div className="flex rounded-xl bg-transparent p-1 border border-border">
                        <Button
                          variant={usageWindow === '7d' ? 'secondary' : 'ghost'}
                          size="sm"
                          onClick={() => {
                            setUsageWindow('7d');
                            setUsagePage(1);
                          }}
                          className={
                            usageWindow === '7d'
                              ? 'rounded-lg bg-muted text-foreground'
                              : 'rounded-lg text-muted-foreground'
                          }
                        >
                          近 7 天
                        </Button>
                        <Button
                          variant={
                            usageWindow === '30d' ? 'secondary' : 'ghost'
                          }
                          size="sm"
                          onClick={() => {
                            setUsageWindow('30d');
                            setUsagePage(1);
                          }}
                          className={
                            usageWindow === '30d'
                              ? 'rounded-lg bg-muted text-foreground'
                              : 'rounded-lg text-muted-foreground'
                          }
                        >
                          近 30 天
                        </Button>
                        <Button
                          variant={
                            usageWindow === 'all' ? 'secondary' : 'ghost'
                          }
                          size="sm"
                          onClick={() => {
                            setUsageWindow('all');
                            setUsagePage(1);
                          }}
                          className={
                            usageWindow === 'all'
                              ? 'rounded-lg bg-muted text-foreground'
                              : 'rounded-lg text-muted-foreground'
                          }
                        >
                          全部
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="text-[13px] font-medium text-muted-foreground">
                        {usageRefreshing
                          ? '刷新中...'
                          : `显示最近 ${filteredUsageHistory.length} 条记录`}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleExportCsv}
                        disabled={filteredUsageHistory.length === 0}
                        className="rounded-full px-4 h-9 border-border bg-transparent hover:bg-muted gap-1.5"
                      >
                        <DownloadOutlined style={{ fontSize: 14 }} />
                        导出 CSV
                      </Button>
                    </div>
                  </div>

                  <UsageBarChart
                    groups={usageGroups}
                    emptyLabel="暂无使用记录"
                    totalLabel="总 Token"
                    inputLabel="输入"
                    outputLabel="输出"
                    cacheLabel="缓存"
                  />

                  <div className="space-y-3 pt-2">
                    {pagedUsageHistory.map((entry) => (
                      <div
                        key={`${entry.sessionId}-${entry.timestamp}`}
                        className="rounded-2xl bg-transparent border border-border p-5 hover:bg-muted transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold text-[15px] text-foreground truncate">
                              {entry.model || '未知模型'}
                            </p>
                            <p className="text-[13px] text-muted-foreground truncate mt-0.5">
                              {[formatUsageSource(entry.provider), formatUsageSource(entry.agentId), entry.sessionId]
                                .filter(Boolean)
                                .join(' • ')}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className={getUsageTotalClass(entry)}>
                              {formatUsageTotal(entry)}
                            </p>
                            {entry.usageStatus === 'missing' && (
                              <p className="text-[12px] text-muted-foreground mt-0.5">
                                无使用量数据
                              </p>
                            )}
                            {entry.usageStatus === 'error' && (
                              <p className="text-[12px] text-red-500 dark:text-red-400 mt-0.5">
                                解析错误
                              </p>
                            )}
                            <p className="text-[12px] text-muted-foreground mt-0.5">
                              {formatUsageTimestamp(entry.timestamp)}
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] font-medium text-muted-foreground">
                          {entry.usageStatus === 'available' || entry.usageStatus === undefined ? (
                            <>
                              <span className="flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-full bg-sky-500"></div>
                                输入 {formatTokenCount(entry.inputTokens)}
                              </span>
                              <span className="flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-full bg-violet-500"></div>
                                输出 {formatTokenCount(entry.outputTokens)}
                              </span>
                              {entry.cacheReadTokens > 0 && (
                                <span className="flex items-center gap-1.5">
                                  <div className="w-2 h-2 rounded-full bg-amber-500"></div>
                                  缓存读取 {formatTokenCount(entry.cacheReadTokens)}
                                </span>
                              )}
                              {entry.cacheWriteTokens > 0 && (
                                <span className="flex items-center gap-1.5">
                                  <div className="w-2 h-2 rounded-full bg-amber-500"></div>
                                  缓存写入 {formatTokenCount(entry.cacheWriteTokens)}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[12px]">
                              {entry.usageStatus === 'missing'
                                ? '无使用量数据'
                                : '使用量解析错误'}
                            </span>
                          )}
                          {typeof entry.costUsd === 'number' &&
                            Number.isFinite(entry.costUsd) && (
                              <span className="flex items-center gap-1.5 ml-auto text-foreground/80 bg-muted px-2 py-0.5 rounded-md">
                                费用 ${entry.costUsd.toFixed(4)}
                              </span>
                            )}
                          {devModeUnlocked && entry.content && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 rounded-full px-2.5 text-[11.5px] border-border"
                              onClick={() => setSelectedUsageEntry(entry)}
                            >
                              查看内容
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2">
                    <p className="text-[13px] font-medium text-muted-foreground">
                      第 {safeUsagePage} / {usageTotalPages} 页
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setUsagePage((page) => Math.max(1, page - 1))
                        }
                        disabled={safeUsagePage <= 1}
                        className="rounded-full px-4 h-9 border-border bg-transparent hover:bg-muted"
                      >
                        <LeftOutlined
                          style={{ fontSize: 16, marginRight: 4 }}
                        />
                        上一页
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setUsagePage((page) =>
                            Math.min(usageTotalPages, page + 1),
                          )
                        }
                        disabled={safeUsagePage >= usageTotalPages}
                        className="rounded-full px-4 h-9 border-border bg-transparent hover:bg-muted"
                      >
                        下一页
                        <RightOutlined
                          style={{ fontSize: 16, marginLeft: 4 }}
                        />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <UsageContentPopup
        open={devModeUnlocked && !!selectedUsageEntry}
        content={selectedUsageEntry?.content || ''}
        onClose={() => setSelectedUsageEntry(null)}
      />
    </div>
  );
}

/* 格式化 Token 数量 */
function formatTokenCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Intl.NumberFormat().format(value);
}

/* 格式化费用 */
function formatCost(value: number): string {
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.01) return `$${value.toFixed(3)}`;
  if (value > 0) return `$${value.toFixed(4)}`;
  return '$0';
}

/* Usage 概览指标类型 */
interface UsageMetrics {
  totalTokens: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheRead: number;
  totalCacheWrite: number;
  totalCost: number;
  cacheHitRate: number;
  avgTokensPerSession: number;
  sessionCount: number;
  recordCount: number;
  errorRate: number;
}

/* Usage 概览卡片组件 */
function UsageOverviewCards({ metrics }: { metrics: UsageMetrics }) {
  const cards = [
    {
      label: '总 Token',
      value: formatTokenCount(metrics.totalTokens),
      sub: `输入 ${formatTokenCount(metrics.totalInputTokens)} / 输出 ${formatTokenCount(metrics.totalOutputTokens)}`,
      color: 'text-sky-500',
    },
    {
      label: '总费用',
      value: formatCost(metrics.totalCost),
      sub: `${metrics.recordCount} 条记录`,
      color: 'text-violet-500',
    },
    {
      label: '缓存命中率',
      value: `${metrics.cacheHitRate.toFixed(1)}%`,
      sub: `缓存读取 ${formatTokenCount(metrics.totalCacheRead)}`,
      color: 'text-amber-500',
    },
    {
      label: '平均 Token/会话',
      value: formatTokenCount(Math.round(metrics.avgTokensPerSession)),
      sub: `${metrics.sessionCount} 个会话`,
      color: 'text-emerald-500',
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {cards.map((card) => (
        <div
          key={card.label}
          className="rounded-2xl border border-border bg-card p-4 transition-all hover:shadow-md"
        >
          <p className="text-[12px] font-medium text-muted-foreground mb-1">
            {card.label}
          </p>
          <p className={`text-[22px] font-bold ${card.color} leading-tight`}>
            {card.value}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1 truncate">
            {card.sub}
          </p>
        </div>
      ))}
    </div>
  );
}

/* 格式化使用时间戳 */
function formatUsageTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/* 使用量柱状图组件 */
function UsageBarChart({
  groups,
  emptyLabel,
  totalLabel,
  inputLabel,
  outputLabel,
  cacheLabel,
}: {
  groups: Array<{
    label: string;
    totalTokens: number;
    inputTokens: number;
    outputTokens: number;
    cacheTokens: number;
  }>;
  emptyLabel: string;
  totalLabel: string;
  inputLabel: string;
  outputLabel: string;
  cacheLabel: string;
}) {
  if (groups.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-8 text-center text-[14px] font-medium text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  const maxTokens = Math.max(...groups.map((group) => group.totalTokens), 1);

  return (
    <div className="space-y-4 bg-transparent p-5 rounded-2xl border border-border">
      <div className="flex flex-wrap gap-4 text-[13px] font-medium text-muted-foreground mb-2">
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
          {inputLabel}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
          {outputLabel}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
          {cacheLabel}
        </span>
      </div>
      {groups.map((group) => (
        <div key={group.label} className="space-y-1.5">
          <div className="flex items-center justify-between gap-3 text-[13.5px]">
            <span className="truncate font-semibold text-foreground">
              {group.label}
            </span>
            <span className="text-muted-foreground font-medium">
              {totalLabel}: {formatTokenCount(group.totalTokens)}
            </span>
          </div>
          <div className="h-3.5 overflow-hidden rounded-full bg-muted">
            <div
              className="flex h-full overflow-hidden rounded-full"
              style={{
                width:
                  group.totalTokens > 0
                    ? `${Math.max((group.totalTokens / maxTokens) * 100, 6)}%`
                    : '0%',
              }}
            >
              {group.inputTokens > 0 && (
                <div
                  className="h-full bg-sky-500"
                  style={{
                    width: `${(group.inputTokens / group.totalTokens) * 100}%`,
                  }}
                />
              )}
              {group.outputTokens > 0 && (
                <div
                  className="h-full bg-violet-500"
                  style={{
                    width: `${(group.outputTokens / group.totalTokens) * 100}%`,
                  }}
                />
              )}
              {group.cacheTokens > 0 && (
                <div
                  className="h-full bg-amber-500"
                  style={{
                    width: `${(group.cacheTokens / group.totalTokens) * 100}%`,
                  }}
                />
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default Models;
