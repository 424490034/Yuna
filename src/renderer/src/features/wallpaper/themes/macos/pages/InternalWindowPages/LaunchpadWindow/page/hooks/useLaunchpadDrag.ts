import { useCallback } from 'react';
import { LaunchpadAppItem } from '../types';
import { createAppFromLaunchpadItem } from '../utils/appMapper';
import {
  LAUNCHPAD_APP_DRAG_MIME,
  serializeLaunchpadDragPayload,
} from '../../../../../utils/launchpadDragPayload';

type LaunchpadDragEvent = React.DragEvent<HTMLElement>;

export const useLaunchpadDrag = (): {
  handleDragStart: (params: {
    event: LaunchpadDragEvent;
    app: LaunchpadAppItem;
  }) => void;
} => {
  const handleDragStart = useCallback(
    (params: { event: LaunchpadDragEvent; app: LaunchpadAppItem }) => {
      const payload = serializeLaunchpadDragPayload({
        payload: {
          app: createAppFromLaunchpadItem(params.app),
          source: params.app.source,
        },
      });

      params.event.dataTransfer.effectAllowed = 'copy';
      params.event.dataTransfer.setData(LAUNCHPAD_APP_DRAG_MIME, payload);
    },
    [],
  );

  return { handleDragStart };
};
