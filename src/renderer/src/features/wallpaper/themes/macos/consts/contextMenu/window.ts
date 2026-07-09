import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';

export const MacWindowMenus: MacMenuItem[] = [
  { label: '最小化', action: MacContextActionKeys.WindowMinimize },
  { label: '缩放', action: MacContextActionKeys.WindowZoom },
  { label: '', type: 'hr' },
  { label: '置顶', action: MacContextActionKeys.WindowAlwaysOnTop, checked: false },
  { label: '关闭', action: MacContextActionKeys.WindowClose },
];