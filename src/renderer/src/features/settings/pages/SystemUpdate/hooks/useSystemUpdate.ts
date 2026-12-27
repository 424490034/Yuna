import type {
  AutoUpdateSettings,
  AutoUpdateSettingField,
  AutoUpdateStatus,
} from '../types';
import { useAutoUpdatePreferences } from './useAutoUpdateSettings';
import { useUpdateFeed } from './useUpdateFeed';

/** 系统更新页状态与操作 */
export interface SystemUpdateController {
  /** 当前应用版本 */
  version: string;
  /** 更新状态 */
  status: AutoUpdateStatus;
  /** 是否正在检查更新 */
  checking: boolean;
  /** 是否正在发起下载 */
  downloading: boolean;
  /** 是否正在安装并重启 */
  installing: boolean;
  /** 自动更新偏好 */
  settings: AutoUpdateSettings;
  /** 正在保存的偏好字段 */
  savingField: AutoUpdateSettingField | null;
  /** 偏好读取或保存错误 */
  settingsError: string;
  /** 重启确认弹窗是否打开 */
  confirmOpen: boolean;
  /** 手动检查更新 */
  onCheck: () => void;
  /** 下载可用更新 */
  onDownload: () => void;
  /** 打开重启确认弹窗 */
  onRequestInstall: () => void;
  /** 关闭重启确认弹窗 */
  onCancelInstall: () => void;
  /** 确认安装更新并重启 */
  onConfirmInstall: () => void;
  /** 切换自动更新 */
  onToggleEnabled: () => void;
  /** 切换差分下载 */
  onToggleDifferential: () => void;
}

/** 系统更新控制器：组合更新链路与共享偏好 */
export const useSystemUpdate = (): SystemUpdateController => {
  const feed = useUpdateFeed();
  const preferences = useAutoUpdatePreferences();
  return { ...feed, ...preferences };
};
