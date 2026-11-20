/**
 * 七期能力设置面板：分区字段编辑、保存、重置与恢复默认。
 */

import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n';
import { usePhase7Settings } from '../../../../../../../src/hooks/usePhase7Settings';
import type { Phase7SettingValue } from '../../../../../../../src/services/phase7SettingsModel';
import { SettingsPhase7Field } from './SettingsPhase7Field';
import { SettingsPhase7EvalCard } from './phase7/SettingsPhase7EvalCard';
import { SettingsPhase7TinyCard } from './phase7/SettingsPhase7TinyCard';
import { SettingsPhase7WebkitCard } from './phase7/SettingsPhase7WebkitCard';
import { SettingsPhase7DownloadsCard } from './phase7/SettingsPhase7DownloadsCard';
import { SettingsPhase7SpotlightCard } from './phase7/SettingsPhase7SpotlightCard';
import { SettingsPhase7OvnfsCard } from './phase7/SettingsPhase7OvnfsCard';
import { SettingsPhase7PredictCard } from './phase7/SettingsPhase7PredictCard';
import { SettingsPhase7ProToolsCard } from './phase7/SettingsPhase7ProToolsCard';
import { SettingsPhase7WebkitInstallCard } from './phase7/SettingsPhase7WebkitInstallCard';
import { SettingsPhase7LaunchCard } from './phase7/SettingsPhase7LaunchCard';
import { SettingsPhase7PtyCard } from './phase7/SettingsPhase7PtyCard';
import { SettingsPhase7OvnfsPrepareCard } from './phase7/SettingsPhase7OvnfsPrepareCard';
import { SettingsPhase7HealthCard } from './phase7/SettingsPhase7HealthCard';

/** 七期能力设置面板 */
export function SettingsPhase7Panel() {
  // 国际化翻译函数
  const { t } = useI18n();
  // 七期设置表单状态与操作
  const {
    sections,
    values,
    normalized,
    errors,
    dirty,
    loading,
    saving,
    loadError,
    saveError,
    lastSaveSucceeded,
    save,
    reset,
    resetToDefaults,
    setValue,
  } = usePhase7Settings({ auto: true });
  // 加载或保存期间禁用全部操作
  const busy = loading || saving;
  // 运行时工具区域是否展开
  const [runtimeToolsOpen, setRuntimeToolsOpen] = useState(false);

  /** 切换运行时工具区域 */
  const handleToggleRuntimeTools = useCallback(() => {
    setRuntimeToolsOpen((prev) => !prev);
  }, []);

  /** 同步单个字段值 */
  const handleValueChange = useCallback(
    (path: string, value: Phase7SettingValue) => {
      setValue(path, value);
    },
    [setValue],
  );

  /** 提交保存 */
  const handleSave = useCallback(() => {
    void save();
  }, [save]);

  /** 恢复到最近一次基线 */
  const handleReset = useCallback(() => {
    reset();
  }, [reset]);

  /** 恢复安全默认值 */
  const handleRestoreDefaults = useCallback(() => {
    resetToDefaults();
  }, [resetToDefaults]);

  return (
    <div className="ref-settings-panel">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-row">
          <div className="ref-settings-agent-card-title">{t('settings.phase7.title')}</div>
          <div className="ref-settings-agent-card-row">
            <button
              type="button"
              className="ref-settings-agent-new-btn"
              disabled={busy || !dirty}
              onClick={handleSave}
            >
              {saving ? t('settings.phase7.loading') : t('settings.phase7.save')}
            </button>
            <button
              type="button"
              className="ref-settings-agent-new-btn"
              disabled={busy || !dirty}
              onClick={handleReset}
            >
              {t('settings.phase7.reset')}
            </button>
            <button
              type="button"
              className="ref-settings-agent-new-btn"
              disabled={busy}
              onClick={handleRestoreDefaults}
            >
              {t('settings.phase7.restore')}
            </button>
          </div>
        </div>

        {loading ? (
          <p className="ref-settings-field-hint ref-settings-a-row-top16" role="status">
            {t('settings.phase7.loading')}
          </p>
        ) : null}
        {lastSaveSucceeded && !dirty ? (
          <div className="ref-settings-plugins-inline-notice ref-settings-a-row-top16" role="status">
            {t('settings.phase7.saved')}
          </div>
        ) : null}
        {loadError ? (
          <div className="ref-settings-plugins-inline-error ref-settings-a-row-top16" role="alert">
            {t('settings.phase7.failed')}: {loadError}
          </div>
        ) : null}
        {saveError ? (
          <div className="ref-settings-plugins-inline-error ref-settings-a-row-top16" role="alert">
            {t('settings.phase7.failed')}: {saveError}
          </div>
        ) : null}
      </div>

      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-row">
          <div className="ref-settings-agent-card-title">运行时工具</div>
          <button
            type="button"
            className="ref-settings-agent-new-btn"
            onClick={handleToggleRuntimeTools}
          >
            {runtimeToolsOpen ? '收起' : '展开'}
          </button>
        </div>
        <p className="ref-settings-agent-card-desc">
          按需展开沙箱、模型、浏览器、下载、搜索与任务隔离工具，操作直接调用七期运行时 RPC。
        </p>
      </div>

      {runtimeToolsOpen ? (
        <>
          <SettingsPhase7EvalCard settings={normalized} />
          <SettingsPhase7TinyCard />
          <SettingsPhase7WebkitCard />
          <SettingsPhase7DownloadsCard settings={normalized} />
          <SettingsPhase7SpotlightCard settings={normalized} />
          <SettingsPhase7OvnfsCard />
          <SettingsPhase7PredictCard settings={normalized} />
          <SettingsPhase7ProToolsCard />
          <SettingsPhase7WebkitInstallCard settings={normalized} />
          <SettingsPhase7LaunchCard />
          <SettingsPhase7PtyCard />
          <SettingsPhase7OvnfsPrepareCard />
          <SettingsPhase7HealthCard />
        </>
      ) : null}

      {sections.map((section) => (
        <div key={section.key} className="ref-settings-agent-card">
          <div className="ref-settings-agent-card-title">{section.label}</div>
          <p className="ref-settings-agent-card-desc">{section.description}</p>
          {section.fields.map((field) => (
            <SettingsPhase7Field
              key={field.path}
              field={field}
              value={values[field.path]}
              error={errors[field.path]}
              disabled={busy}
              onValueChange={handleValueChange}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
