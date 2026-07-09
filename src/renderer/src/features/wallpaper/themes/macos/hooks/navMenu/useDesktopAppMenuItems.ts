import { useMemo } from 'react';
import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacNavMenuItemKey } from '../../consts/navMenu/navMenuKey';

export const useDesktopAppMenuItems = (): MacMenuItem[] => {
  return useMemo(
    () => [
      {
        label: '启动台',
        key: MacNavMenuItemKey.NavDesktopApp,
      },
    ],
    [],
  );
};
