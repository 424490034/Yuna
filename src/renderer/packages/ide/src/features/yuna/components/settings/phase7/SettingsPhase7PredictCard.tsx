/**
 * 七期本地预测卡：启停本地 n-gram 预测服务，展示运行模式、引擎与统计。
 */

import { useCallback, useMemo, useState } from 'react';
import type { Phase7CapabilitySettings } from '../../../../../../../../../shared/ide/capabilityPhase7Settings';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** 预测服务运行模式 */
type PredictMode = 'stopped' | 'local' | 'daemon';

/** 预测服务状态响应 */
interface PredictStatusResponse {
  /** 是否运行中 */
  running: boolean;
  /** 运行模式 */
  mode: PredictMode;
  /** 设置是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 生效引擎 */
  method: string;
  /** 守护端点 */
  endpoint: string | null;
  /** 守护进程号 */
  pid: number | null;
  /** 当前连接数 */
  connections: number;
  /** 运行时长毫秒 */
  uptimeMs: number;
  /** 预测统计 */
  stats: Record<string, unknown>;
  /** 历史状态 */
  history: Record<string, unknown>;
}

/** 卡片属性 */
interface SettingsPhase7PredictCardProps {
  /** 七期能力设置 */
  settings: Phase7CapabilitySettings;
}

/** 进行中的动作 */
type PendingAction = 'start' | 'stop' | null;

/** 操作成功提示 */
type PredictNotice = 'started' | 'stopped' | null;

/** 运行模式中文文案 */
function describeMode(mode: string): string {
  if (mode === 'local') {
    return '本地进程';
  }
  if (mode === 'daemon') {
    return '后台守护';
  }
  return '已停止';
}

/** 格式化运行时长 */
function formatUptime(ms: number): string {
  // 合法毫秒数折算为总秒数
  const totalSeconds = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  // 小时部分
  const hours = Math.floor(totalSeconds / 3600);
  // 分钟部分
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  // 秒部分
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours} 小时 ${minutes} 分`;
  }
  if (minutes > 0) {
    return `${minutes} 分 ${seconds} 秒`;
  }
  return `${seconds} 秒`;
}

/** 七期本地预测卡 */
export function SettingsPhase7PredictCard({ settings }: SettingsPhase7PredictCardProps) {
  /** 预测运行时状态 */
  const { data, error, loading, run } = usePhase7Runtime<PredictStatusResponse>({
    domain: 'predict',
    action: 'status',
    auto: true,
  });
  /** 当前进行中的动作 */
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  /** 最近一次操作成功提示 */
  const [notice, setNotice] = useState<PredictNotice>(null);
  /** 是否已运行 */
  const running = data?.running ?? false;
  /** 任一请求进行中 */
  const busy = loading || pendingAction !== null;
  /** 启动按钮禁用条件 */
  const startDisabled = !settings.predict.enabled || running || busy;
  /** 停止按钮禁用条件 */
  const stopDisabled = !running || busy;
  /** 刷新按钮禁用条件 */
  const refreshDisabled = busy;
  /** 预测统计 JSON 文本 */
  const statsText = useMemo(() => {
    if (!data?.stats) {
      return '—';
    }
    try {
      return JSON.stringify(data.stats, null, 2);
    } catch {
      return '—';
    }
  }, [data]);

  /** 成功提示文案 */
  const noticeText = useMemo(() => {
    if (notice === 'started') {
      return '预测服务已启动';
    }
    if (notice === 'stopped') {
      return '预测服务已停止';
    }
    return '';
  }, [notice]);

  /** 启动预测服务并刷新状态 */
  const handleStart = useCallback(async () => {
    if (!settings.predict.enabled) {
      return;
    }
    setNotice(null);
    setPendingAction('start');
    try {
      // 启动请求的归一化结果
      const started = await run('start', {
        enabled: true,
        method: settings.predict.engine,
      });
      if (!started.ok) {
        return;
      }
      await run('status');
      setNotice('started');
    } finally {
      setPendingAction(null);
    }
  }, [run, settings.predict.enabled, settings.predict.engine]);

  /** 停止预测服务并刷新状态 */
  const handleStop = useCallback(async () => {
    setNotice(null);
    setPendingAction('stop');
    try {
      // 停止请求的归一化结果
      const stopped = await run('stop');
      if (!stopped.ok) {
        return;
      }
      await run('status');
      setNotice('stopped');
    } finally {
      setPendingAction(null);
    }
  }, [run]);

  /** 刷新预测状态 */
  const handleRefresh = useCallback(() => {
    setNotice(null);
    void run('status');
  }, [run]);

  return (
    <div className="ref-settings-agent-card" data-testid="settings-phase7-predict-card">
      <div className="ref-settings-agent-card-title">本地预测</div>
      <p className="ref-settings-agent-card-desc">
        启动/停止本地 n-gram 预测服务，查看运行模式、引擎与统计。
      </p>

      {!settings.predict.enabled ? (
        <p className="ref-settings-field-hint">预测未启用，请先在设置中开启。</p>
      ) : null}

      <div className="ref-settings-field-row">
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={startDisabled}
          onClick={() => void handleStart()}
        >
          {pendingAction === 'start' ? '启动中...' : '启动'}
        </button>
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={stopDisabled}
          onClick={() => void handleStop()}
        >
          {pendingAction === 'stop' ? '停止中...' : '停止'}
        </button>
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={refreshDisabled}
          onClick={handleRefresh}
        >
          刷新
        </button>
      </div>

      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          {`预测操作失败：${error.error}`}
        </div>
      ) : null}

      {noticeText ? (
        <div className="ref-settings-plugins-inline-notice" role="status">
          {noticeText}
        </div>
      ) : null}

      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">运行模式</span>
        <span className="ref-settings-field-hint">{describeMode(data?.mode ?? 'stopped')}</span>
      </div>
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">引擎</span>
        <span className="ref-settings-field-hint">{data?.method ?? settings.predict.engine}</span>
      </div>
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">仅本地</span>
        <span className="ref-settings-field-hint">
          {data ? (data.localOnly ? '是' : '否') : '—'}
        </span>
      </div>
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">运行时长</span>
        <span className="ref-settings-field-hint">{formatUptime(data?.uptimeMs ?? 0)}</span>
      </div>
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">连接数</span>
        <span className="ref-settings-field-hint">{data?.connections ?? 0}</span>
      </div>
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">预测统计</span>
      </div>
      <pre className="ref-agent-structured-value">{statsText}</pre>
    </div>
  );
}
