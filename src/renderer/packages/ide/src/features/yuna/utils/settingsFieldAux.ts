/**
 * 设置字段辅助信息：把真实来源快照解析为已改标记、默认值、风险提示与环境变量说明。
 */

import type { TFunction } from '../i18n';
import type { SettingsProvenanceValue } from './settingsProvenance';

/** 字段辅助信息视图数据 */
export interface SettingsFieldAuxData {
  /** 是否已被非默认来源修改 */
  readonly modified: boolean;
  /** 默认值展示文本（无法安全展示时为 null） */
  readonly defaultValueText: string | null;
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

/** 格式化默认值：仅展示可安全序列化的标量，其它类型隐藏 */
export function formatSettingsDefaultValue(value: unknown, t: TFunction): string | null {
  if (typeof value === 'boolean') {
    return t(value ? 'settingsFieldAux.valueOn' : 'settingsFieldAux.valueOff');
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return value;
  }
  return null;
}

/** 解析单字段辅助信息：无来源快照或全部缺数据时返回 null，交由 UI 隐藏 */
export function resolveSettingsFieldAux(
  settingId: string,
  entry: SettingsProvenanceValue | undefined,
  t: TFunction,
): SettingsFieldAuxData | null {
  if (!entry) {
    return null;
  }
  // info 非默认来源即视为已改
  const modified = entry.provenance !== 'default';
  const defaultValueText = formatSettingsDefaultValue(entry.defaultValue, t);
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
  // info 全部缺数据时隐藏，避免展示假默认或空占位
  if (!modified && defaultValueText === null && envName === null && warning === null) {
    return null;
  }
  return { modified, defaultValueText, envName, warning };
}
