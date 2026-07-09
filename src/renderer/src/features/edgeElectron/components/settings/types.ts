import type { EdgeElectronSettingsDTO } from '../../../../apis/edge/settings';

// info 设置页分区键
export type SettingsSectionKey = 'privacy' | 'search' | 'startup' | 'favicon';

// info 设置页导航项
export interface SettingsNavItem {
  // info 分区键
  key: SettingsSectionKey;
  // info 分区标题
  label: string;
}

// info 设置页通用属性
export interface SettingsSectionProps {
  // info Edge Electron设置
  settings: EdgeElectronSettingsDTO;
  // info 保存中状态
  saving: boolean;
  // info 设置变更
  onSettingsChange: (data: Partial<EdgeElectronSettingsDTO>) => Promise<void>;
}
