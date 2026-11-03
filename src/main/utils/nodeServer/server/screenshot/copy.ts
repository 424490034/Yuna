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
  // info（截图窗口会话被媒体权限策略拒绝 navigator.clipboard.write，原生通道无此限制）
  const image = nativeImage.createFromDataURL(body.fileData);
  if (image.isEmpty()) {
    throw new Error('invalid image data');
  }
  clipboard.writeImage(image);
  return { status: 'success' };
}
