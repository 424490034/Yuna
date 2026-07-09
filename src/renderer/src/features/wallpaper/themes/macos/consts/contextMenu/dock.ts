import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';

export const MacDockMenus: MacMenuItem[] = [
  { label: '打开', action: MacContextActionKeys.DockOpen },
  {
    label: '在资源管理器中查看',
    action: MacContextActionKeys.OpenExplorerPath,
  },
  { label: '', type: 'hr' },
  { label: '从快捷栏移除', action: MacContextActionKeys.DockRemove },
];

export const MacSystemDockMenus: MacMenuItem[] = [
  { label: '打开', action: MacContextActionKeys.SystemDockOpen },
];
