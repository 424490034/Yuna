import { clipboard, nativeImage } from 'electron';
import { LogicFuncProps } from '../../router';

export type ScreenshotCopyRequest = {
  fileData: string; // base64 DataURL
};

export type ScreenshotCopyResponse = {
  status: 'success';
};

type ScreenshotCopyProps = LogicFuncProps<
  ScreenshotCopyResponse,
  ScreenshotCopyRequest
>;

export default async function ({
  requestBody: { body },
}: ScreenshotCopyProps): Promise<ScreenshotCopyResponse> {
  // info 主进程原生剪贴板写入：绕开 Chromium clipboard-sanitized-write 权限门
  // info（截图窗口默认不可聚焦，原生通道不受渲染层焦点/权限限制）
  const image = nativeImage.createFromDataURL(body.fileData);
  if (image.isEmpty()) {
    throw new Error('invalid image data');
  }
  clipboard.writeImage(image);
  return { status: 'success' };
}
