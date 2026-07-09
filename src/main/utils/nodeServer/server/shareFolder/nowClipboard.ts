import { clipboard } from 'electron';
import { errorLogger } from '../../../logger';

export type NowClipboardResponse = {
  type: 'image' | 'text';
  data: string;
  mimeType?: string;
};

export default async function (): Promise<NowClipboardResponse> {
  try {
    // 优先检测图片
    if (clipboard.availableFormats().some((f) => f.startsWith('image/'))) {
      const image = clipboard.readImage();
      if (!image.isEmpty()) {
        return {
          type: 'image',
          data: image.toPNG().toString('base64'),
          mimeType: 'image/png', // 可选类型：也可用 toJPEG()
        };
      }
    }

    // 默认返回文本
    return {
      type: 'text',
      data: clipboard.readText(),
    };
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
