import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReloadOutlined, SyncOutlined } from '@ant-design/icons';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import {
  useAIKKDiagnosticStatus,
  useAIKKEventsRecent,
  useAIKKNotifyStatus,
} from '../../../../../../apis/ai/aiKK';
import type {
  AIKKDiagnosticSnapshot,
  AIKKNotifyStatusResponse,
} from '../../../../../../apis/ai/aiKK';
import { AIKKDiagnosticDetailCards } from './AIKKDiagnosticDetailCards';
import { AIKKRecentEventsList } from './AIKKRecentEventsList';

/** 状态徽章类型 */
type StatusBadgeVariant = 'success' | 'warning' | 'destructive' | 'secondary';

/** 诊断项类型 */
interface DiagnosticItem {
  /** 诊断项名称 */
  label: string;
  /** 诊断项值 */
  value: string;
  /** 展示状态 */
  variant: StatusBadgeVariant;
}

/** 生成运行状态文案 */
const getRunningText = (running: boolean): string =>
  running ? '运行中' : '空闲';

/** 生成可用状态文案 */
const getAvailableText = (available: boolean): string =>
  available ? '可用' : '不可用';

/** 生成连接状态徽章 */
const getConnectionVariant = (connected: boolean): StatusBadgeVariant =>
  connected ? 'success' : 'destructive';

/** 生成基础诊断列表 */
const buildDiagnosticItems = (
  diagnostic: AIKKDiagnosticSnapshot | null,
  notifyStatus: AIKKNotifyStatusResponse | null,
): DiagnosticItem[] => {
  if (!diagnostic) {
    return [];
  }

  return [
    {
      label: 'Gateway',
      value: diagnostic.gateway.connected
        ? `已连接 · ${diagnostic.gateway.state}`
        : diagnostic.gateway.error || '未连接',
      variant: getConnectionVariant(diagnostic.gateway.connected),
    },
    {
      label: 'Agent',
      value: diagnostic.agent.agentAvailable
        ? diagnostic.agent.agentName ||
          diagnostic.agent.effectiveAgentId ||
          '已绑定'
        : diagnostic.agent.error || '不可用',
      variant: diagnostic.agent.agentAvailable ? 'success' : 'destructive',
    },
    {
      label: '队列',
      value: `${getRunningText(diagnostic.queue.running)} · 待处理 ${diagnostic.queue.pendingCount}`,
      variant: diagnostic.queue.lastError ? 'warning' : 'success',
    },
    {
      label: '桌面窗口',
      value: diagnostic.desktop.error
        ? diagnostic.desktop.error
        : diagnostic.desktop.isVisible
          ? '已显示'
          : diagnostic.desktop.isCreated
            ? '已创建未显示'
            : '未创建',
      variant: diagnostic.desktop.error ? 'destructive' : 'success',
    },
    {
      label: '通知桥',
      value: notifyStatus?.error
        ? notifyStatus.error
        : `最近消息 ${notifyStatus?.lastMessageType || diagnostic.notify.lastMessageType || '暂无'}`,
      variant:
        notifyStatus?.error || diagnostic.notify.error
          ? 'destructive'
          : 'success',
    },
    {
      label: '录音互斥',
      value: diagnostic.recording.active
        ? `${diagnostic.recording.owner} 占用中`
        : '空闲',
      variant: diagnostic.recording.active ? 'warning' : 'success',
    },
    {
      label: '语音',
      value: diagnostic.voice.error
        ? diagnostic.voice.error
        : `${diagnostic.voice.enabled ? '已启用' : '未启用'} · ${diagnostic.voice.engine || '未配置'}`,
      variant: diagnostic.voice.error ? 'destructive' : 'secondary',
    },
    {
      label: '截图',
      value: diagnostic.screenshot.error
        ? diagnostic.screenshot.error
        : getAvailableText(diagnostic.screenshot.available),
      variant: diagnostic.screenshot.available ? 'success' : 'warning',
    },
  ];
};

/** aiKK 诊断面板 */
export function AIKKDiagnosticsPanel() {
  /** 获取诊断状态 */
  const [
    { data: diagnosticResponse, loading: diagnosticLoading },
    refreshDiagnostic,
  ] = useAIKKDiagnosticStatus();

  /** 获取最近事件 */
  const [{ data: recentEventsResponse }, refreshRecentEvents] =
    useAIKKEventsRecent(false);

  /** 获取通知桥状态 */
  const [{ data: notifyStatusResponse }, refreshNotifyStatus] =
    useAIKKNotifyStatus();

  /** 自动刷新开关 */
  const [autoRefresh, setAutoRefresh] = useState(false);

  /** 诊断刷新引用 */
  const refreshDiagnosticRef = useRef(refreshDiagnostic);
  refreshDiagnosticRef.current = refreshDiagnostic;

  /** 事件刷新引用 */
  const refreshRecentEventsRef = useRef(refreshRecentEvents);
  refreshRecentEventsRef.current = refreshRecentEvents;

  /** 通知刷新引用 */
  const refreshNotifyStatusRef = useRef(refreshNotifyStatus);
  refreshNotifyStatusRef.current = refreshNotifyStatus;

  /** 诊断快照 */
  const diagnostic = diagnosticResponse?.success
    ? diagnosticResponse.data
    : null;

  /** 通知桥状态 */
  const notifyStatus = notifyStatusResponse?.success
    ? notifyStatusResponse.data
    : null;

  /** 最近事件列表 */
  const recentEvents = recentEventsResponse?.success
    ? recentEventsResponse.data
    : [];

  /** 诊断项列表 */
  const diagnosticItems = useMemo(
    () => buildDiagnosticItems(diagnostic, notifyStatus),
    [diagnostic, notifyStatus],
  );

  /** 刷新诊断数据 */
  const refreshAll = useCallback(async () => {
    await Promise.all([
      refreshDiagnosticRef.current(),
      refreshRecentEventsRef.current({ data: { limit: 8 } }),
      refreshNotifyStatusRef.current(),
    ]);
  }, []);

  /** 切换自动刷新 */
  const toggleAutoRefresh = useCallback(() => {
    setAutoRefresh((current) => !current);
  }, []);

  /** 自动刷新诊断数据 */
  useEffect(() => {
    if (!autoRefresh) {
      return undefined;
    }
    const interval = setInterval(() => {
      void Promise.all([
        refreshDiagnosticRef.current(),
        refreshRecentEventsRef.current({ data: { limit: 8 } }),
        refreshNotifyStatusRef.current(),
      ]);
    }, 5000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
            诊断中心
          </h3>
          <p className="text-[13px] text-muted-foreground mt-1">
            汇总 OpenClaw 通信、桌面窗口、录音互斥与通知桥状态
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={toggleAutoRefresh}
            className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
          >
            <SyncOutlined
              spin={autoRefresh}
              style={{ fontSize: 14, marginRight: 6 }}
            />
            {autoRefresh ? '停止自动刷新' : '自动刷新'}
          </Button>
          <Button
            variant="outline"
            onClick={(): void => void refreshAll()}
            disabled={diagnosticLoading}
            className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
          >
            <ReloadOutlined style={{ fontSize: 14, marginRight: 6 }} />
            刷新
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-border p-5 bg-muted/30 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {diagnosticItems.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-foreground/80">
                  {item.label}
                </span>
                <Badge variant={item.variant}>{item.value}</Badge>
              </div>
            </div>
          ))}
        </div>

        <AIKKDiagnosticDetailCards diagnostic={diagnostic} />

        <AIKKRecentEventsList
          events={recentEvents}
          updatedAt={diagnostic?.updatedAt ?? null}
        />
      </div>
    </div>
  );
}

export default AIKKDiagnosticsPanel;
