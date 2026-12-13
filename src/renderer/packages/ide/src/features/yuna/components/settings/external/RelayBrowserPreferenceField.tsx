// info 中继目标浏览器选择：对应 browser.relayBrowser，决定扩展安装与扩展管理页打开的浏览器

import { useCallback } from 'react';

import {
  RELAY_BROWSER_PREFERENCES,
  type RelayBrowserPreference,
} from '../../../../../../../../../shared/ide/capabilitySettings';
import { useI18n } from '../../../i18n';

/** 非 auto 选项的展示名（浏览器专有名词不做翻译） */
const BROWSER_NAMES: Record<Exclude<RelayBrowserPreference, 'auto'>, string> = {
  chrome: 'Chrome',
  chromium: 'Chromium',
  edge: 'Edge',
  brave: 'Brave',
  helium: 'Helium',
};

/** 选择字段属性 */
interface Props {
  /** 当前偏好 */
  value: RelayBrowserPreference;
  /** 偏好变更 */
  onChange: (next: RelayBrowserPreference) => void;
}

/** 中继目标浏览器选择字段 */
export function RelayBrowserPreferenceField({ value, onChange }: Props) {
  const { t } = useI18n();

  /** 选项展示文案 */
  const labelFor = useCallback(
    (preference: RelayBrowserPreference): string =>
      preference === 'auto'
        ? t('settings.externalCalls.relayBrowserAuto')
        : BROWSER_NAMES[preference],
    [t],
  );

  /** 选择某个偏好 */
  const handleSelect = useCallback(
    (preference: RelayBrowserPreference) => {
      if (preference !== value) {
        onChange(preference);
      }
    },
    [onChange, value],
  );

  return (
    <section className="ref-settings-capability-block">
      <div className="ref-settings-capability-block-head">
        <h4 className="ref-settings-capability-block-title">
          {t('settings.externalCalls.relayBrowserLabel')}
        </h4>
      </div>
      <div
        className="ref-settings-relay-actions"
        role="group"
        aria-label={t('settings.externalCalls.relayBrowserLabel')}
      >
        {RELAY_BROWSER_PREFERENCES.map((preference) => (
          <button
            key={preference}
            type="button"
            className={`ref-settings-agent-new-btn${value === preference ? ' ref-settings-agent-new-btn--emph' : ''}`}
            aria-pressed={value === preference}
            onClick={() => handleSelect(preference)}
          >
            {labelFor(preference)}
          </button>
        ))}
      </div>
      <p className="ref-settings-field-hint">{t('settings.externalCalls.relayBrowserHint')}</p>
    </section>
  );
}
