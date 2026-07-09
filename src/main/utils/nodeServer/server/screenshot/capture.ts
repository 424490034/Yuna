import { LogicFuncProps } from '../../router';
import { getShotScreenImg } from '../../../routerWin/screenshot/win';

export type ScreenshotCaptureRequest = {
  displayId?: number;
};

export type ScreenshotCaptureResponse = {
  img: string;
  display: Electron.Display;
};

type ScreenshotCaptureProps = LogicFuncProps<
  ScreenshotCaptureResponse,
  ScreenshotCaptureRequest
>;

export default async function (_: ScreenshotCaptureProps) {
  // 返回当前显示器截图
  const data = await getShotScreenImg();
  return data;
}
