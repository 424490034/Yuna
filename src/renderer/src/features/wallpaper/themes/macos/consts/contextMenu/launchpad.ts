import type { DesktopAppViewMode } from '../../providers';
import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';

// info 桌面应用查看方式选项
export const LaunchpadViewModeOptions: Array<{
  label: string;
  value: DesktopAppViewMode;
}> = [
  { label: '超大图标', value: 'extraLarge' },
  { label: '大图标', value: 'large' },
  { label: '中等图标', value: 'medium' },
  { label: '小图标', value: 'small' },
];

export const MacLaunchpadAppMenus: MacMenuItem[] = [
  { label: '打开', action: MacContextActionKeys.LaunchpadAppOpen },
  {
    label: '在资源管理器中查看',
    action: MacContextActionKeys.OpenExplorerPath,
  },
  { label: '', type: 'hr' },
  { label: '移入快捷方式', action: MacContextActionKeys.LaunchpadAppAddToDock },
  {
    label: '移出快捷方式',
    action: MacContextActionKeys.LaunchpadAppRemoveFromDock,
  },
];
