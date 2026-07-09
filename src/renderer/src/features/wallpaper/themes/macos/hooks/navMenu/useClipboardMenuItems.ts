import { useMemo } from 'react';
import { MacNavMenuItemKey } from '../../consts/navMenu/navMenuKey';
import type { MacMenuItem } from '../../providers/ContextMenuProvider';

export const useClipboardMenuItems = (): MacMenuItem[] => {
  return useMemo(
    () => [
      {
        key: MacNavMenuItemKey.NavClipboardPanel,
        label: '剪贴板',
      },
    ],
    [],
  );
};
