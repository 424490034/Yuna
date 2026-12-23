/**
 * 七期设置 Hook 类型：入参、返回值、加载与保存结果。
 */

import type { Phase7CapabilitySettings } from '../../../shared/ide/capabilityPhase7Settings';
import type {
  Phase7SettingValue,
  Phase7SettingsErrors,
  Phase7SettingsField,
  Phase7SettingsFormValues,
  Phase7SettingsSection,
} from '../services/phase7SettingsModel';

/** Hook 入参 */
export interface UsePhase7SettingsOptions {
  /** 是否挂载后自动加载 */
  auto?: boolean;
}

/** 加载结果 */
export interface Phase7SettingsLoadResult {
  /** 是否成功 */
  ok: boolean;
  /** 加载后的扁平值 */
  values: Phase7SettingsFormValues;
  /** 失败说明 */
  error: string | null;
}

/** 保存结果 */
export interface Phase7SettingsSaveResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败说明 */
  error: string | null;
  /** 校验错误映射 */
  errors?: Phase7SettingsErrors;
  /** 保存后的归一化扁平值 */
  values?: Phase7SettingsFormValues;
}

/** Hook 返回值 */
export interface UsePhase7SettingsState {
  /** 分区目录 */
  sections: readonly Phase7SettingsSection[];
  /** 字段平铺列表 */
  fields: readonly Phase7SettingsField[];
  /** 当前扁平值 */
  values: Phase7SettingsFormValues;
  /** 归一化设置 */
  normalized: Phase7CapabilitySettings;
  /** 当前校验错误 */
  errors: Phase7SettingsErrors;
  /** 是否存在未保存修改 */
  dirty: boolean;
  /** 是否正在加载 */
  loading: boolean;
  /** 是否正在保存 */
  saving: boolean;
  /** 加载失败说明 */
  loadError: string | null;
  /** 保存失败说明 */
  saveError: string | null;
  /** 最近一次保存是否成功 */
  lastSaveSucceeded: boolean;
  /** 加载设置 */
  load: () => Promise<Phase7SettingsLoadResult>;
  /** 保存设置 */
  save: (values?: Phase7SettingsFormValues) => Promise<Phase7SettingsSaveResult>;
  /** 重置到最近一次加载基线 */
  reset: () => void;
  /** 重置为安全默认值 */
  resetToDefaults: () => void;
  /** 更新单个字段 */
  setValue: (path: string, value: Phase7SettingValue) => void;
  /** 批量更新字段 */
  setValues: (patch: Phase7SettingsFormValues) => void;
  /** 主动校验当前表单 */
  validate: () => Phase7SettingsErrors;
}
