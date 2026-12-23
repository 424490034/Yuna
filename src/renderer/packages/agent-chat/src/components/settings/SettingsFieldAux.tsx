/**
 * 设置字段辅助信息：面板导语、环境变量覆盖说明与风险提示。
 *
 * 所有内容均为可选；缺数据时不渲染任何占位。
 */

import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { resolveSettingsFieldAux } from '../../utils/settingsFieldAux';
import type { SettingsProvenanceValue } from '../../utils/settingsProvenance';

/** 辅助信息入参（全部可选，按真实数据渲染） */
export interface SettingsFieldAuxProps {
  /** 面板导语（分组层级使用） */
  lead?: string;
  /** 设置项声明的环境变量名 */
  envName?: string | null;
  /** 风险提示文案 */
  warning?: string | null;
}

/** 设置字段辅助信息 */
export function SettingsFieldAux({ lead, envName, warning }: SettingsFieldAuxProps) {
  const { t } = useI18n();
  // info 环境变量名与风险文案非空才展示
  const hasEnv = (envName ?? '') !== '';
  const hasWarning = (warning ?? '') !== '';
  // info 全部缺数据时隐藏，避免空占位
  if (!lead && !hasEnv && !hasWarning) {
    return null;
  }
  return (
    <div className="ref-settings-field-aux">
      {lead ? <p className="ref-settings-lead">{lead}</p> : null}
      {hasEnv && envName ? (
        <p className="ref-settings-env-badge" title={t('settingsFieldAux.envHint', { name: envName })}>
          <span className="ref-settings-env-badge-name">{`$${envName}`}</span>
          <span className="ref-settings-env-badge-label">{t('settingsFieldAux.envLabel')}</span>
        </p>
      ) : null}
      {hasWarning && warning ? (
        <p className="ref-settings-field-warning" role="alert">
          {warning}
        </p>
      ) : null}
    </div>
  );
}

/** 由真实来源快照驱动的字段辅助信息 */
export interface SettingsFieldAuxFromProvenanceProps {
  /** 点分设置键 */
  readonly settingId: string;
  /** 该键的真实来源快照（缺省时隐藏全部辅助信息） */
  readonly entry?: SettingsProvenanceValue;
}

/** 由真实来源快照驱动的字段辅助信息 */
export function SettingsFieldAuxFromProvenance({
  settingId,
  entry,
}: SettingsFieldAuxFromProvenanceProps) {
  const { t } = useI18n();
  // info 来源快照变化时才重新解析，避免渲染路径重复计算
  const data = useMemo(
    () => resolveSettingsFieldAux(settingId, entry, t),
    [settingId, entry, t],
  );
  if (!data) {
    return null;
  }
  return <SettingsFieldAux {...data} />;
}
