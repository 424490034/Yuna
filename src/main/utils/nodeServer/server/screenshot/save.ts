import { LogicFuncProps } from '../../router';
import { downloadImg } from '../../../routerWin/screenshot/win';

export type ScreenshotSaveRequest = {
  fileName: string;
  fileData: string; // base64 DataURL
  bounds?: Electron.Rectangle;
  isPin?: boolean;
  isShow?: boolean;
};

export type ScreenshotSaveResponse = {
  status: 'success';
};

type ScreenshotSaveProps = LogicFuncProps<
  ScreenshotSaveResponse,
  ScreenshotSaveRequest
>;

export default async function ({
  requestBody: { body },
}: ScreenshotSaveProps): Promise<ScreenshotSaveResponse> {
  await downloadImg(body);
  return { status: 'success' };
}
