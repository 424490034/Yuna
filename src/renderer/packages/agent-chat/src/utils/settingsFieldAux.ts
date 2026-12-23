/**
 * 设置字段辅助信息：把真实来源快照解析为风险提示与环境变量说明。
 */

import type { TFunction } from '../i18n';
import type { SettingsProvenanceValue } from './settingsProvenance';

/** 字段辅助信息视图数据 */
export interface SettingsFieldAuxData {
  /** 设置项声明的环境变量名（未声明时为 null） */
  readonly envName: string | null;
  /** 风险提示文案（无风险时为 null） */
  readonly warning: string | null;
}

/** 高风险字段规则：仅在真实生效值命中时展示 */
interface SettingsFieldRiskRule {
  /** 点分设置键 */
  readonly settingId: string;
  /** 风险文案 i18n 键 */
  readonly messageKey: string;
  /** 依据生效值判定风险是否成立 */
  readonly isActive: (value: unknown) => boolean;
}

// info 高风险字段规则：基于真实生效值判定，不构造占位数据
const SETTINGS_FIELD_RISK_RULES: readonly SettingsFieldRiskRule[] = [
  {
    settingId: 'agent.shellPermissionMode',
    messageKey: 'settingsFieldAux.warn.shellAlways',
    isActive: (value) => value === 'always',
  },
  {
    settingId: 'agent.shouldAvoidPermissionPrompts',
    messageKey: 'settingsFieldAux.warn.avoidPrompts',
    isActive: (value) => value === true,
  },
];

/** 解析单字段辅助信息：无来源快照或全部缺数据时返回 null，交由 UI 隐藏 */
export function resolveSettingsFieldAux(
  settingId: string,
  entry: SettingsProvenanceValue | undefined,
  t: TFunction,
): SettingsFieldAuxData | null {
  if (!entry) {
    return null;
  }
  const envName = entry.envName ?? null;
  // info 命中高风险规则时生成字段级风险提示
  const risk = SETTINGS_FIELD_RISK_RULES.find(
    (rule) => rule.settingId === settingId && rule.isActive(entry.value),
  );
  // info 环境变量覆盖优先提示，避免用户误以为界面修改会生效
  const warning =
    entry.provenance === 'env' && envName
      ? t('settingsFieldAux.warn.envOverride', { name: envName })
      : risk
        ? t(risk.messageKey)
        : null;
  // info 全部缺数据时隐藏，避免空占位
  if (envName === null && warning === null) {
    return null;
  }
  return { envName, warning };
}
