import React, { ReactElement, useCallback } from 'react';
import useStore from '../../hooks/useStore';
import useCall from '../../hooks/useCall';
import useCanvasContextRef from '../../hooks/useCanvasContextRef';
import useHistory from '../../hooks/useHistory';
import useReset from '../../hooks/useReset';
import ScreenshotsButton from '../../ScreenshotsButton';
import composeImage from '../../composeImage';
import { ScissorOutlined } from '@ant-design/icons';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function Pin(): ReactElement<any> {
  const { image, width, height, history, bounds, lang } = useStore();
  const canvasContextRef = useCanvasContextRef();
  const [, historyDispatcher] = useHistory();
  const call = useCall();
  const reset = useReset();

  const onClick = useCallback(() => {
    historyDispatcher.clearSelect();
    setTimeout(() => {
      if (!canvasContextRef.current || !image || !bounds) {
        return;
      }
      composeImage({
        image,
        width,
        height,
        history,
        bounds,
      }).then((blob) => {
        call('onPin', blob, bounds);
        reset();
      });
    });
  }, [
    canvasContextRef,
    historyDispatcher,
    image,
    width,
    height,
    history,
    bounds,
    call,
    reset,
  ]);

  return (
    <ScreenshotsButton title={lang.operation_pin_title} onClick={onClick}>
      <ScissorOutlined />
    </ScreenshotsButton>
  );
}
