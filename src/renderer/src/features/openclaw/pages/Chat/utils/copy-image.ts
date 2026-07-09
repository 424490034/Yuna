import { readBinaryFile } from '../../../lib/api-client';

/** 图片复制目标 */
export interface ImageCopyTarget {
  /** 图片本地路径 */
  filePath?: string;
  /** 图片预览 data URL */
  preview?: string | null;
  /** 图片 base64 数据 */
  base64?: string;
  /** 图片 MIME 类型 */
  mimeType?: string;
}

/** 判断浏览器是否支持写入图片剪贴板 */
export function canWriteImageToClipboard(): boolean {
  return typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);
}

/** 获取安全的图片 MIME 类型 */
function getImageMimeType(mimeType?: string): string {
  return mimeType?.startsWith('image/') ? mimeType : 'image/png';
}

/** 从二进制数据构造 Blob */
function blobFromBytes(data: Uint8Array, mimeType: string): Blob {
  const copy = new Uint8Array(data);
  return new Blob([copy], { type: mimeType });
}

/** 从 data URL 读取 Blob */
async function blobFromDataUrl(dataUrl: string): Promise<Blob | null> {
  try {
    const response = await fetch(dataUrl);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

/** 写入图片 Blob 到系统剪贴板 */
async function writeImageBlob(blob: Blob, fallbackMimeType: string): Promise<boolean> {
  if (!canWriteImageToClipboard()) return false;
  const type = blob.type || fallbackMimeType;
  await navigator.clipboard.write([new ClipboardItem({ [type]: blob })]);
  return true;
}

/** 复制图片到系统剪贴板 */
export async function copyImageToClipboard(target: ImageCopyTarget): Promise<boolean> {
  const mimeType = getImageMimeType(target.mimeType);

  try {
    if (target.base64) {
      const blob = await blobFromDataUrl(`data:${mimeType};base64,${target.base64}`);
      return blob ? writeImageBlob(blob, mimeType) : false;
    }

    if (target.preview?.startsWith('data:')) {
      const blob = await blobFromDataUrl(target.preview);
      return blob ? writeImageBlob(blob, mimeType) : false;
    }

    if (target.filePath) {
      const result = await readBinaryFile(target.filePath);
      if (!result.ok || !result.data) return false;
      return writeImageBlob(blobFromBytes(result.data, result.mimeType || mimeType), mimeType);
    }
  } catch {
    return false;
  }

  return false;
}
