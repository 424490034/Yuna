import type { SettingCardDef } from './constants';
import { RESTART_KEYS } from './constants';

/** 容量单位倍数 */
const SIZE_UNITS: Record<string, number> = {
  '': 1,
  K: 1024,
  M: 1024 ** 2,
  G: 1024 ** 3,
  T: 1024 ** 4,
};

/**
 * 解析配置中的数值
 * aria2 会返回 64M、1M 等带单位字符串，统一转换为字节数
 * @param value 原始配置值
 * @returns 数值，无法解析时返回空字符串
 */
export const parseConfigNumber = (value: unknown): number | '' => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  if (typeof value !== 'string') {
    return '';
  }

  const matched = /^([0-9]+(?:\.[0-9]+)?)\s*([KMGT]?)(?:I?B)?$/i.exec(
    value.trim(),
  );
  if (!matched) {
    return '';
  }

  const amount = Number(matched[1]);
  if (!Number.isFinite(amount)) {
    return '';
  }
  const unit = matched[2].toUpperCase();
  return Math.round(amount * (SIZE_UNITS[unit] ?? 1));
};

/** 设置风险标记 */
export interface SettingsRiskFlags {
  /** 是否切换为永久删除 */
  permanentDeletion: boolean;
  /** 是否自动删除未选中文件 */
  removeUnselectedFiles: boolean;
  /** 是否允许覆盖已有文件 */
  overwriteExisting: boolean;
  /** 是否需要重启引擎 */
  restartEngine: boolean;
  /** 是否存在任一风险 */
  requiresConfirmation: boolean;
}

/**
 * 评估设置变更风险
 * 仅对会删除文件、覆盖文件或重启引擎的变更要求二次确认
 * @param card 当前设置卡片
 * @param draft 当前草稿
 * @param initial 初始值
 * @returns 风险标记
 */
export const assessSettingsRisk = (
  card: SettingCardDef,
  draft: Record<string, string | number | boolean>,
  initial: Record<string, string | number | boolean>,
): SettingsRiskFlags => {
  let permanentDeletion = false;
  let removeUnselectedFiles = false;
  let overwriteExisting = false;
  let restartEngine = false;

  card.groups.forEach((group) => {
    group.fields.forEach((field) => {
      const value = draft[field.key];
      const previous = initial[field.key];
      if (Object.is(value, previous)) {
        return;
      }
      if (field.key === 'file-deletion-mode' && value === 'permanent') {
        permanentDeletion = true;
      }
      if (field.key === 'bt-remove-unselected-file' && value === true) {
        removeUnselectedFiles = true;
      }
      if (field.key === 'allow-overwrite' && value === true) {
        overwriteExisting = true;
      }
      if (RESTART_KEYS.includes(field.key)) {
        restartEngine = true;
      }
    });
  });

  return {
    permanentDeletion,
    removeUnselectedFiles,
    overwriteExisting,
    restartEngine,
    requiresConfirmation:
      permanentDeletion ||
      removeUnselectedFiles ||
      overwriteExisting ||
      restartEngine,
  };
};
