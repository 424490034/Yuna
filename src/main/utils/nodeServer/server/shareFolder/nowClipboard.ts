import { clipboard } from 'electron';
import { errorLogger } from '../../../logger';
import { getClipboardImage } from '../../../native/clipboard';
import { readClipboardImageBuffer } from '../../../clipboard/clipboardW3c';

export type NowClipboardResponse = {
  type: 'image' | 'text';
  data: string;
  mimeType?: string;
};

export default async function (): Promise<NowClipboardResponse> {
  try {
    // 优先检测图片
    const imageBuffer = getClipboardImage() ?? (await readClipboardImageBuffer());
    if (imageBuffer?.length) {
      return {
        type: 'image',
        data: imageBuffer.toString('base64'),
        mimeType: 'image/png', // 可选类型：也可用 toJPEG()
      };
    }

    // 默认返回文本
    return {
      type: 'text',
      data: await clipboard.readText(),
    };
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
