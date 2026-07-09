import { useCallback } from 'react';
import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from '../../consts/contextMenu/contextMenuKeys';
import { useOpenDeskApp } from '../../../../../../apis/contextMenu/desktopApp';

export const useNavActionHandlers = () => {
  const [, openDeskApp] = useOpenDeskApp();

  const handle = useCallback((item: MacMenuItem): boolean => {
    if (item.action === MacContextActionKeys.OpenDesktopApp) {
      const lp = item.params?.lnkPath;
      if (typeof lp === 'string' && lp.length > 0) {
        openDeskApp({ data: { lnkPath: lp } });
        return true;
      }
    }
    return false;
  }, [openDeskApp]);

  return { handle };
};