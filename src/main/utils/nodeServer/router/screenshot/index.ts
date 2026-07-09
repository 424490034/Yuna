import { NodeIPCServerUrl } from '../../consts/router';
import screenshotCapture from '../../server/screenshot/capture';
import screenshotSave from '../../server/screenshot/save';
import screenshotCancel from '../../server/screenshot/cancel';
import screenshotDisplays from '../../server/screenshot/displays';
import screenshotWindows from '../../server/screenshot/windows';

export const screenshotRouter = {
  [NodeIPCServerUrl.ScreenshotCapture]: screenshotCapture,
  [NodeIPCServerUrl.ScreenshotSave]: screenshotSave,
  [NodeIPCServerUrl.ScreenshotCancel]: screenshotCancel,
  [NodeIPCServerUrl.ScreenshotGetDisplays]: screenshotDisplays,
  [NodeIPCServerUrl.ScreenshotWindows]: screenshotWindows,
};