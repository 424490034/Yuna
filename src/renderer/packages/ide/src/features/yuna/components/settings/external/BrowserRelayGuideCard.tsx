// info 常用浏览器 Relay 引导卡：连接状态、安装步骤与安装/检测入口

import { useMemo } from 'react';

import type { BrowserRelayStatus } from '../../../../../../../../../shared/ide/browserRelay';
import { useI18n } from '../../../i18n';

/** Relay RPC 动作 */
type RelayAction = 'status' | 'ensure' | 'install' | 'openExtensions' | 'openFolder';

/** 引导卡属性 */
interface Props {
  /** 最新状态 */
  status: BrowserRelayStatus | null;
  /** 正在执行的动作 */
  busy: string | null;
  /** 错误信息 */
  error: string;
  /** 执行动作 */
  onAction: (action: RelayAction) => void;
}

/** 常用浏览器 Relay 引导卡 */
export function BrowserRelayGuideCard({ status, busy, error, onAction }: Props) {
  const { t } = useI18n();

  /** 当前连接状态文案 */
  const stateText = useMemo(() => {
    if (!status) {
      return t('settings.externalCalls.relayStateUnknown');
    }
    if (!status.service.running) {
      return t('settings.externalCalls.relayStateStopped');
    }
    if (status.service.connected) {
      return t('settings.externalCalls.relayStateConnected');
    }
    return t('settings.externalCalls.relayStateWaiting');
  }, [status, t]);

  /** 当前常用浏览器文案 */
  const browserText = useMemo(() => {
    if (!status) {
      return '';
    }
    return status.browser.kind === 'unsupported'
      ? t('settings.externalCalls.browserUnsupported')
      : status.browser.label;
  }, [status, t]);

  return (
    <section className="ref-settings-agent-card ref-settings-relay-card" aria-labelledby="ref-relay-guide-title">
      <div className="ref-settings-agent-card-row">
        <div>
          <div className="ref-settings-agent-card-title" id="ref-relay-guide-title">
            {t('settings.externalCalls.relayTitle')}
          </div>
          <p className="ref-settings-agent-card-desc">{t('settings.externalCalls.relayDesc')}</p>
        </div>
        <span className={`ref-settings-relay-dot ${status?.service.connected ? 'is-on' : ''}`} aria-hidden />
      </div>

      <div className="ref-settings-relay-status" role="status" aria-live="polite">
        <span>{stateText}</span>
        {browserText ? <span className="ref-settings-relay-sep">·</span> : null}
        {browserText ? <span>{browserText}</span> : null}
        {status?.extension.needsUpdate ? (
          <>
            <span className="ref-settings-relay-sep">·</span>
            <span className="ref-settings-relay-warn">{t('settings.externalCalls.relayNeedsUpdate')}</span>
          </>
        ) : status?.extension.needsReload ? (
          <>
            <span className="ref-settings-relay-sep">·</span>
            <span className="ref-settings-relay-warn">{t('settings.externalCalls.relayNeedsReload')}</span>
          </>
        ) : null}
      </div>

      <ol className="ref-settings-relay-steps">
        <li>{t('settings.externalCalls.relayStepInstall')}</li>
        <li>{t('settings.externalCalls.relayStepOpen')}</li>
        <li>{t('settings.externalCalls.relayStepReload')}</li>
      </ol>

      <div className="ref-settings-relay-actions">
        <button
          type="button"
          className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
          disabled={busy !== null}
          onClick={() => onAction('install')}
        >
          {busy === 'install'
            ? t('settings.externalCalls.relayInstalling')
            : status?.extension.needsUpdate
              ? t('settings.externalCalls.relayUpdate')
              : status?.extension.installed
                ? t('settings.externalCalls.relayReinstall')
                : t('settings.externalCalls.relayInstall')}
        </button>
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={busy !== null || status?.browser.kind === 'unsupported'}
          onClick={() => onAction('openExtensions')}
        >
          {t('settings.externalCalls.relayOpenExtensions')}
        </button>
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={busy !== null}
          onClick={() => onAction('openFolder')}
        >
          {t('settings.externalCalls.relayOpenFolder')}
        </button>
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={busy !== null}
          onClick={() => onAction('ensure')}
        >
          {busy === 'ensure'
            ? t('settings.externalCalls.relayRefreshing')
            : t('settings.externalCalls.relayRefresh')}
        </button>
      </div>

      {status?.extension.dir ? (
        <p className="ref-settings-field-hint ref-settings-relay-path">{status.extension.dir}</p>
      ) : null}
      {error ? <p className="ref-settings-field-hint is-error">{error}</p> : null}
    </section>
  );
}
