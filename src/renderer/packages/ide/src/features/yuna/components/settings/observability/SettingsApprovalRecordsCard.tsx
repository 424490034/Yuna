/**
 * 审批记录回放卡：按会话线程读取审批请求/结算记录并展示回放状态。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { useObservabilityRpc } from '../../../../../../../../src/hooks/useObservabilityRpc';
import type { ApprovalReplayData } from '../../../../../../../../src/services/observabilityService';
import type { ToolApprovalReplayEntry } from '../../../../../../../../../main/utils/aiRuntime/ide/session/toolApprovalRecordsCore';

/** 回放状态展示键 */
const STATUS_LABEL_KEYS: Record<string, string> = {
  pending: 'settings.observability.status.pending',
  approved: 'settings.observability.status.approved',
  denied: 'settings.observability.status.denied',
  cancelled: 'settings.observability.status.cancelled',
  timeout: 'settings.observability.status.timeout',
};

/** 审批记录回放卡属性 */
interface SettingsApprovalRecordsCardProps {
  /** 默认会话线程 id（来自当前会话） */
  defaultThreadId?: string;
}

/** 格式化时间戳 */
function formatTime(value: number | null, locale: string): string {
  return value === null ? '—' : new Date(value).toLocaleString(locale);
}

/** 审批记录回放卡 */
export function SettingsApprovalRecordsCard({ defaultThreadId = '' }: SettingsApprovalRecordsCardProps) {
  /** 国际化 */
  const { t, locale } = useI18n();
  /** 线程 id 输入 */
  const [threadId, setThreadId] = useState(defaultThreadId);
  /** 工具名过滤输入 */
  const [toolName, setToolName] = useState('');
  /** 审批回放请求状态 */
  const { data, error, loading, run } = useObservabilityRpc<ApprovalReplayData>({
    action: 'approvalReplay',
  });

  /** 当前会话变化时同步默认线程 id */
  useEffect(() => {
    setThreadId(defaultThreadId);
  }, [defaultThreadId]);

  /** 线程 id 是否为空 */
  const threadEmpty = threadId.trim().length === 0;
  /** 加载按钮是否禁用 */
  const loadDisabled = threadEmpty || loading;

  /** 执行回放查询 */
  const handleLoad = useCallback(async () => {
    if (loadDisabled) {
      return;
    }
    const normalizedTool = toolName.trim();
    await run({
      threadId: threadId.trim(),
      ...(normalizedTool ? { toolName: normalizedTool } : {}),
    });
  }, [loadDisabled, run, threadId, toolName]);

  /** 回放条目 */
  const entries = useMemo(() => data?.entries ?? [], [data]);

  /** 读取状态文案 */
  const statusLabel = useCallback(
    (status: ToolApprovalReplayEntry['status']) => t(STATUS_LABEL_KEYS[status] ?? status),
    [t],
  );

  return (
    <div
      className="ref-settings-agent-card"
      data-testid="settings-approval-records-card"
      aria-busy={loading}
      aria-labelledby="settings-approval-records-title"
    >
      <div
        id="settings-approval-records-title"
        className="ref-settings-agent-card-title"
      >
        {t('settings.observability.approvalTitle')}
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.observability.approvalDesc')}</p>

      <label className="ref-settings-field" htmlFor="observability-approval-thread">
        <span className="ref-settings-git-label">{t('settings.observability.threadId')}</span>
        <input
          id="observability-approval-thread"
          className="ref-settings-a-input-full"
          aria-label={t('settings.observability.threadId')}
          placeholder={t('settings.observability.threadIdPlaceholder')}
          value={threadId}
          onChange={(event) => setThreadId(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void handleLoad();
            }
          }}
        />
      </label>

      <label className="ref-settings-field" htmlFor="observability-approval-tool">
        <span className="ref-settings-git-label">{t('settings.observability.toolName')}</span>
        <input
          id="observability-approval-tool"
          className="ref-settings-a-input-full"
          aria-label={t('settings.observability.toolName')}
          placeholder={t('settings.observability.toolNamePlaceholder')}
          value={toolName}
          onChange={(event) => setToolName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void handleLoad();
            }
          }}
        />
      </label>

      <div className="ref-settings-field-row">
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={loadDisabled}
          aria-label={
            loading
              ? t('settings.observability.loadingAria')
              : t('settings.observability.approvalLoadAria')
          }
          onClick={() => void handleLoad()}
        >
          {loading ? t('settings.observability.loading') : t('settings.observability.load')}
        </button>
      </div>

      {threadEmpty ? (
        <p className="ref-settings-field-hint">{t('settings.observability.noThread')}</p>
      ) : null}

      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          {`${t('settings.observability.failed')}: ${error.error}`}
        </div>
      ) : null}

      {!error && data && entries.length === 0 ? (
        <p className="ref-settings-field-hint" role="status">
          {t('settings.observability.empty')}
        </p>
      ) : null}

      {entries.length > 0 ? (
        <div
          className="ref-settings-observability-list"
          role="list"
          aria-label={t('settings.observability.approvalList')}
        >
          {entries.map((entry) => (
            <div
              key={entry.approvalId}
              className="ref-settings-observability-row"
              role="listitem"
            >
              <div className="ref-settings-observability-row-head">
                <span className="ref-settings-observability-name" title={entry.toolName}>
                  {entry.toolName}
                </span>
                <span className="ref-settings-observability-badge">{statusLabel(entry.status)}</span>
              </div>
              <div className="ref-settings-observability-meta">
                {`${t('settings.observability.requestedAt')}: ${formatTime(entry.requestedAt, locale)}`}
              </div>
              <div className="ref-settings-observability-meta">
                {`${t('settings.observability.resolvedAt')}: ${formatTime(entry.resolvedAt, locale)}`}
              </div>
              {entry.reason ? (
                <div className="ref-settings-observability-meta" title={entry.reason}>
                  {`${t('settings.observability.reason')}: ${entry.reason}`}
                </div>
              ) : null}
              <div className="ref-settings-observability-meta" title={entry.approvalId}>
                {entry.approvalId}
                {entry.stale ? ` · ${t('settings.observability.stale')}` : ''}
                {entry.duplicateRequests + entry.duplicateResolutions > 0
                  ? ` · ${t('settings.observability.duplicates')}: ${
                      entry.duplicateRequests + entry.duplicateResolutions
                    }`
                  : ''}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
