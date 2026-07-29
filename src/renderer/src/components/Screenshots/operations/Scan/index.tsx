import React, { ReactElement, useCallback } from 'react';
import QrScanner from 'qr-scanner';
import useStore from '../../hooks/useStore';
import useCall from '../../hooks/useCall';
import useCanvasContextRef from '../../hooks/useCanvasContextRef';
import useHistory from '../../hooks/useHistory';
import useReset from '../../hooks/useReset';
import ScreenshotsButton from '../../ScreenshotsButton';
import composeImage from '../../composeImage';
import { QrcodeOutlined } from '@ant-design/icons';
import { useMessage } from '../../../../hooks/useMessage';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function Scan(): ReactElement<any> {
  const { image, width, height, history, bounds, lang } = useStore();
  const { info } = useMessage();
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
      })
        .then(async (blob) => {
          const result = await QrScanner.scanImage(blob);
          if (result) {
            call('onScan', result);
          }

          reset();
        })
        .catch(() => {
          info('未识别到二维码');
        });
    });
  }, [
    historyDispatcher,
    canvasContextRef,
    image,
    bounds,
    width,
    height,
    history,
    reset,
    call,
    info,
  ]);

  return (
    <ScreenshotsButton
      title={lang.operation_scan_title}
      icon="icon-scan"
      onClick={onClick}
    >
      <QrcodeOutlined />
    </ScreenshotsButton>
  );
}
