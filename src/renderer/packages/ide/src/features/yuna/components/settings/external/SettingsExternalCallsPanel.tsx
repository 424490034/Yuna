// info 独立「外部调用」设置页：浏览器引擎、登录态策略、Relay 引导与电脑操作

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import type {
  BrowserEngineMode,
  CapabilitySettings,
  ExternalBrowserMode,
} from '../../../../../../../../../shared/ide/capabilitySettings';
import {
  BROWSER_ENGINE_MODES,
  EXTERNAL_BROWSER_MODES,
} from '../../../../../../../../../shared/ide/capabilitySettings';
import type { BrowserRelayStatus } from '../../../../../../../../../shared/ide/browserRelay';
import { useI18n } from '../../../i18n';
import { useBrowserRelayRpc } from '../../../apis/browserRelay';
import { CapabilityRadioCard, CapabilityToggleCard } from '../CapabilityOptionCard';
import { BrowserRelayGuideCard } from './BrowserRelayGuideCard';

/** 方向键步进映射 */
const ARROW_STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** 浏览器图标 */
function IconBrowser() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <path d="M3 9h18" />
      <circle cx="12" cy="14.25" r="2.75" />
    </svg>
  );
}

/** 登录态图标 */
function IconUser() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c.9-3.5 3.4-5.5 7-5.5s6.1 2 7 5.5" />
    </svg>
  );
}

/** 桌面图标 */
function IconDesktop() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M12 16.5V20M8.5 20h7" />
    </svg>
  );
}

/** 面板属性 */
interface Props {
  /** 当前能力设置 */
  value: CapabilitySettings;
  /** 设置变更 */
  onChange: (next: CapabilitySettings) => void;
}

/** 独立「外部调用」设置页 */
export function SettingsExternalCallsPanel({ value, onChange }: Props) {
  const { t } = useI18n();
  const [, request] = useBrowserRelayRpc();
  const requestRef = useRef(request);
  requestRef.current = request;
  const [status, setStatus] = useState<BrowserRelayStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const engineRefs = useRef<Record<BrowserEngineMode, HTMLButtonElement | null>>({
    builtin: null,
    external: null,
  });
  const modeRefs = useRef<Record<ExternalBrowserMode, HTMLButtonElement | null>>({
    auto: null,
    dedicated: null,
  });

  /** 执行 Relay RPC 并更新状态 */
  const runRelay = useCallback(
    async (action: 'status' | 'ensure' | 'install' | 'openExtensions' | 'openFolder') => {
      setBusy(action);
      setError('');
      try {
        const response = await requestRef.current({ data: { action } });
        const payload = response?.data;
        if (payload?.status) {
          setStatus(payload.status);
        }
        if (payload && !payload.ok) {
          setError(payload.error ?? 'browser-relay-failed');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  // info 外置 auto 启动中继；外置 dedicated 只读状态；内置不触达 worker
  useEffect(() => {
    if (value.browserEngine !== 'external') {
      return;
    }
    void runRelay(value.externalBrowserMode === 'auto' ? 'ensure' : 'status');
  }, [runRelay, value.browserEngine, value.externalBrowserMode]);

  /** 切换浏览器引擎 */
  const handleEngineChange = useCallback(
    (mode: BrowserEngineMode) => {
      onChange({ ...value, browserEngine: mode });
    },
    [onChange, value],
  );

  /** 切换登录态策略 */
  const handleModeChange = useCallback(
    (mode: ExternalBrowserMode) => {
      onChange({ ...value, externalBrowserMode: mode });
    },
    [onChange, value],
  );

  /** 切换电脑操作 */
  const handleComputerToggle = useCallback(() => {
    onChange({ ...value, computerEnabled: !value.computerEnabled });
  }, [onChange, value]);

  /** 单选组方向键 */
  const handleKeyDown = useCallback(
    (
      event: KeyboardEvent<HTMLDivElement>,
      current: string,
      modes: readonly string[],
      select: (mode: string) => void,
      refs: { current: Record<string, HTMLButtonElement | null> },
    ) => {
      const step = ARROW_STEPS[event.key];
      if (step === undefined) {
        return;
      }
      event.preventDefault();
      const index = modes.indexOf(current);
      const next = modes[(index + step + modes.length) % modes.length];
      select(next);
      refs.current[next]?.focus();
    },
    [],
  );

  return (
    <div className="ref-settings-panel">
      <p className="ref-settings-lead">{t('settings.externalCalls.lead')}</p>

      <section className="ref-settings-capability-block">
        <div className="ref-settings-capability-block-head">
          <h4 className="ref-settings-capability-block-title">
            {t('settings.externalCalls.browserEngine')}
          </h4>
        </div>
        <div
          className="ref-settings-capability-list"
          role="radiogroup"
          aria-label={t('settings.externalCalls.browserEngine')}
          onKeyDown={(event) =>
            handleKeyDown(event, value.browserEngine, BROWSER_ENGINE_MODES, (next) =>
              handleEngineChange(next as BrowserEngineMode),
            engineRefs)
          }
        >
          <CapabilityRadioCard
            icon={<IconBrowser />}
            title={t('settings.externalCalls.engineBuiltin')}
            description={t('settings.externalCalls.engineBuiltinDesc')}
            selected={value.browserEngine === 'builtin'}
            tabIndex={value.browserEngine === 'builtin' ? 0 : -1}
            buttonRef={(element) => { engineRefs.current.builtin = element; }}
            onSelect={() => handleEngineChange('builtin')}
          />
          <CapabilityRadioCard
            icon={<IconBrowser />}
            title={t('settings.externalCalls.engineExternal')}
            description={t('settings.externalCalls.engineExternalDesc')}
            selected={value.browserEngine === 'external'}
            tabIndex={value.browserEngine === 'external' ? 0 : -1}
            buttonRef={(element) => { engineRefs.current.external = element; }}
            onSelect={() => handleEngineChange('external')}
          />
        </div>
        <p className="ref-settings-field-hint">{t('settings.externalCalls.browserEngineHint')}</p>
      </section>

      {value.browserEngine === 'external' ? (
        <>
          <section className="ref-settings-capability-block">
            <div className="ref-settings-capability-block-head">
              <h4 className="ref-settings-capability-block-title">
                {t('settings.externalCalls.loginMode')}
              </h4>
            </div>
            <div
              className="ref-settings-capability-list"
              role="radiogroup"
              aria-label={t('settings.externalCalls.loginMode')}
              onKeyDown={(event) =>
                handleKeyDown(event, value.externalBrowserMode, EXTERNAL_BROWSER_MODES, (next) =>
                  handleModeChange(next as ExternalBrowserMode),
                modeRefs)
              }
            >
              <CapabilityRadioCard
                icon={<IconUser />}
                title={t('settings.externalCalls.loginModeAuto')}
                description={t('settings.externalCalls.loginModeAutoDesc')}
                selected={value.externalBrowserMode === 'auto'}
                tabIndex={value.externalBrowserMode === 'auto' ? 0 : -1}
                buttonRef={(element) => { modeRefs.current.auto = element; }}
                onSelect={() => handleModeChange('auto')}
              />
              <CapabilityRadioCard
                icon={<IconBrowser />}
                title={t('settings.externalCalls.loginModeDedicated')}
                description={t('settings.externalCalls.loginModeDedicatedDesc')}
                selected={value.externalBrowserMode === 'dedicated'}
                tabIndex={value.externalBrowserMode === 'dedicated' ? 0 : -1}
                buttonRef={(element) => { modeRefs.current.dedicated = element; }}
                onSelect={() => handleModeChange('dedicated')}
              />
            </div>
          </section>

          {value.externalBrowserMode === 'auto' ? (
            <BrowserRelayGuideCard
              status={status}
              busy={busy}
              error={error}
              onAction={runRelay}
            />
          ) : null}
        </>
      ) : null}

      <section className="ref-settings-capability-block">
        <CapabilityToggleCard
          icon={<IconDesktop />}
          title={t('settings.externalCalls.computer')}
          description={t('settings.externalCalls.computerDesc')}
          selected={value.computerEnabled}
          ariaLabel={t('settings.externalCalls.computer')}
          onToggle={handleComputerToggle}
        />
      </section>
    </div>
  );
}
