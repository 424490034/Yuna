/**
 * Electron 44 剪贴板异步接口封装：按 W3C 形态读取图片、写入图片与富文本。
 */
import { clipboard, ClipboardItem } from 'electron';

/**
 * 读取剪贴板中第一张图片的字节。
 * @returns PNG 等图片格式字节；没有图片或读取失败时返回 null
 */
export async function readClipboardImageBuffer(): Promise<Buffer | null> {
  try {
    /** 剪贴板条目列表 */
    const items = await clipboard.read();
    for (const item of items) {
      /** 第一条图片类型 */
      const imageType = item.types.find((type) => type.startsWith('image/'));
      if (imageType === undefined) {
        continue;
      }
      /** 图片载荷 */
      const payload = await item.getType(imageType);
      if (payload instanceof Blob) {
        return Buffer.from(await payload.arrayBuffer());
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 以 PNG 字节写入剪贴板图片。
 * @param png PNG 图片字节
 */
export async function writeClipboardImageBuffer(png: Buffer): Promise<void> {
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([Uint8Array.from(png)], { type: 'image/png' }) }),
  ]);
}

/**
 * 同时写入纯文本与 HTML。
 * @param text 纯文本内容
 * @param html HTML 内容
 */
export async function writeClipboardTextAndHtml(text: string, html: string): Promise<void> {
  await clipboard.write([
    new ClipboardItem({ 'text/plain': text, 'text/html': html }),
  ]);
}
