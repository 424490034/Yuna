// info 独立「Agent 预设」设置页：选择新会话默认模式（标准 / PTC），选择即落盘并显示保存态

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AGENT_PRESET_MODES,
  normalizeAgentPresetSettings,
  type AgentPresetMode,
  type AgentPresetSettings,
} from '../../../vendor/shared/ide/agentPresetSettings';
import { useI18n } from '../../../i18n';

/** settings:get 中与当前面板相关的形状 */
type SettingsSnapshot = {
  /** 预设设置域 */
  agentPresets?: unknown;
} & Record<string, unknown>;

/** 面板属性 */
interface Props {
  /** 渲染进程 shell（经 settings:get/set 读写持久化设置） */
  shell: NonNullable<Window['yunaShell']> | null | undefined;
}

/** 标准模式图标 */
function IconStandard() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9h8M8 12h8M8 15h5" />
    </svg>
  );
}

/** PTC 模式图标 */
function IconPtc() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />
    </svg>
  );
}

/** Agent 预设设置面板 */
export function AgentPresetSettingsPanel({ shell }: Props) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<AgentPresetSettings>(() =>
    normalizeAgentPresetSettings(undefined),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  savingRef.current = saving;
  const mountedRef = useRef(true);

  // info 挂载时读取持久化设置域并回显
  useEffect(() => {
    mountedRef.current = true;
    if (!shell) {
      return undefined;
    }
    shell
      .invoke('settings:get')
      .then((snapshot) => {
        if (!mountedRef.current) {
          return;
        }
        const snap = snapshot as SettingsSnapshot | undefined;
        setSettings(normalizeAgentPresetSettings(snap?.agentPresets));
      })
      .catch(() => {
        if (mountedRef.current) {
          setError(t('settings.agentPresets.loadFailed'));
        }
      });
    return () => {
      mountedRef.current = false;
    };
  }, [shell, t]);

  /** 选择默认预设并立即保存 */
  const handleSelect = useCallback(
    async (mode: AgentPresetMode) => {
      if (!shell || savingRef.current || settings.newSessionDefault === mode) {
        return;
      }
      setSaving(true);
      setError('');
      try {
        const response = (await shell.invoke('settings:set', {
          agentPresets: { newSessionDefault: mode },
        })) as { ok?: boolean; error?: string } | undefined;
        if (response && response.ok === false) {
          throw new Error(response.error || 'save-failed');
        }
        if (mountedRef.current) {
          setSettings((prev) => ({ ...prev, newSessionDefault: mode }));
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (mountedRef.current) {
          setSaving(false);
        }
      }
    },
    [settings.newSessionDefault, shell],
  );

  /** 两项模式卡片文案定义 */
  const cards = useMemo(
    () =>
      AGENT_PRESET_MODES.map((mode) => ({
        mode,
        title: t(mode === 'ptc' ? 'settings.agentPresets.ptc' : 'settings.agentPresets.standard'),
        description: t(
          mode === 'ptc' ? 'settings.agentPresets.ptcDesc' : 'settings.agentPresets.standardDesc',
        ),
        icon: mode === 'ptc' ? <IconPtc /> : <IconStandard />,
      })),
    [t],
  );

  return (
    <div className="ref-settings-panel">
      <section className="ref-settings-capability-block" aria-labelledby="agent-preset-default-title">
        <div className="ref-settings-capability-block-head">
          <h4 className="ref-settings-capability-block-title" id="agent-preset-default-title">
            {t('settings.agentPresets.defaultTitle')}
          </h4>
        </div>
        <p className="ref-settings-field-hint">{t('settings.agentPresets.hint')}</p>
        <div
          className="ref-settings-capability-list"
          role="radiogroup"
          aria-label={t('settings.agentPresets.defaultTitle')}
          aria-busy={saving}
        >
          {cards.map((card) => {
            const selected = settings.newSessionDefault === card.mode;
            return (
              <button
                key={card.mode}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={saving}
                className={`ref-settings-capability-card ${selected ? 'is-selected' : ''}`}
                onClick={() => {
                  void handleSelect(card.mode);
                }}
              >
                <span className="ref-settings-capability-card-icon" aria-hidden>
                  {card.icon}
                </span>
                <span className="ref-settings-capability-card-text">
                  <span className="ref-settings-capability-card-title">{card.title}</span>
                  <span className="ref-settings-capability-card-desc">{card.description}</span>
                </span>
                <span className="ref-settings-capability-card-check" aria-hidden />
              </button>
            );
          })}
        </div>
        {saving ? (
          <p className="ref-settings-field-hint" role="status" aria-live="polite">
            {t('settings.agentPresets.saving')}
          </p>
        ) : null}
        {error ? (
          <p className="ref-settings-field-hint" role="alert">
            {error}
          </p>
        ) : null}
      </section>
    </div>
  );
}
