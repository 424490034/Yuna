/**
 * cordisLanguageModelAttachment — 桥多模态附件保存面。
 *
 * ai-sdk FilePart（用户图片/文件统一形态）→ 官方 attachments 服务引用：
 * base64 字节还原、图片 mediaType 收窄（含 magic bytes 嗅探）、
 * saveImage/saveFile 落库；服务缺失或保存失败时降级为占位文本块，
 * 绝不阻塞请求组装。
 */
import { getOfficialAttachmentsService } from '../ide/plugins/cordis/services/dshSessionCompat';

import { isRecord } from './cordisLanguageModelRequest';
import type { CordisLlmContentBlock } from './cordisLlmBridgeTypes';

/** 官方图片附件引用窄面（saveImage 返回值） */
type SavedImageRef = Extract<CordisLlmContentBlock, { type: 'image' }>['attachment'];

/** 官方文件附件引用窄面（saveFile 返回值） */
type SavedFileRef = Extract<CordisLlmContentBlock, { type: 'file' }>['attachment'];

/** 官方 saveImage 支持的图片 mediaType 收窄清单 */
const IMAGE_MEDIA_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** 标准 base64 载荷形态（ai-sdk data: URL 拆包后的纯 base64 串） */
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * FilePart 数据 → 字节流
 *
 * Uint8Array 原样；字符串按纯 base64 解码（ai-sdk 已把 data: URL 拆包）；
 * URL 实例在 supportedUrls={} 下不下载、无法取字节，返回 undefined。
 *
 * @param data FilePart.data 原始值
 * @returns 字节流；不可得时 undefined
 */
function fileDataToBytes(data: unknown): Uint8Array | undefined {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (typeof data === 'string' && data.length > 0 && BASE64_PATTERN.test(data)) {
    return new Uint8Array(Buffer.from(data, 'base64'));
  }
  return undefined;
}

/** 收窄图片 mediaType（官方仅支持四种位图格式；列表外返回 undefined） */
function narrowImageMediaType(
  mediaType: string,
): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | undefined {
  return (IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)
    ? (mediaType as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif')
    : undefined;
}

/** 按 magic bytes 嗅探位图格式（mediaType 为 image/* 或缺失时兜底判型） */
function sniffImageMediaType(bytes: Uint8Array):
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | undefined {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[8] === 0x57 && bytes[9] === 0x45) {
    return 'image/webp';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  return undefined;
}

/** 构造附件不可用占位文本块 */
function unavailableTextBlock(isImage: boolean, name: string | undefined): CordisLlmContentBlock {
  const label = name !== undefined ? `：${name}` : '';
  return { type: 'text', text: `[${isImage ? '图片' : '文件'}内容不可用${label}]` };
}

/**
 * ai-sdk file part → 官方内容块（图片走 saveImage、其余走 saveFile）
 *
 * image/* 或缺失 mediaType 按 magic bytes 判型后走 saveImage；
 * 服务不可用、字节不可得或保存失败时降级为占位文本块。
 *
 * @param part ai-sdk file part（mediaType + data + filename）
 * @returns 官方内容块（单个）
 */
export async function convertFilePartToBlock(part: {
  mediaType?: string;
  data?: unknown;
  filename?: string;
}): Promise<CordisLlmContentBlock> {
  const mediaType = typeof part.mediaType === 'string' ? part.mediaType : '';
  const bytes = fileDataToBytes(part.data);
  const name = typeof part.filename === 'string' && part.filename ? part.filename : undefined;
  const service = getOfficialAttachmentsService();
  if (!service || !bytes) {
    const looksImage = mediaType.startsWith('image/') || sniffImageMediaType(bytes ?? new Uint8Array()) !== undefined;
    return unavailableTextBlock(looksImage, name);
  }
  // info 图片判型：显式收窄类型优先，image/* 或缺失按字节嗅探
  const imageType =
    narrowImageMediaType(mediaType) ??
    (mediaType.startsWith('image/') || mediaType === '' ? sniffImageMediaType(bytes) : undefined);
  if (imageType && service.saveImage) {
    try {
      const ref: SavedImageRef = await service.saveImage({
        data: bytes,
        mediaType: imageType,
        ...(name !== undefined ? { name } : {}),
      });
      return { type: 'image', attachment: ref };
    } catch {
      // info 保存失败按占位文本降级，不阻断请求组装
      return unavailableTextBlock(true, name);
    }
  }
  if (service.saveFile) {
    try {
      const ref: SavedFileRef = await service.saveFile({
        data: bytes,
        ...(name !== undefined ? { name } : {}),
      });
      return { type: 'file', attachment: ref };
    } catch {
      // info 保存失败按占位文本降级，不阻断请求组装
      return unavailableTextBlock(false, name);
    }
  }
  return unavailableTextBlock(imageType !== undefined, name);
}

/**
 * 工具结果多模态项 → 官方内容块
 *
 * text/file-data/image-data 直转；url/id 形态在 supportedUrls={} 下不下载、
 * 附件 id 亦无字节面，统一占位说明。
 *
 * @param item content 输出数组中的单项
 * @returns 官方内容块
 */
export async function convertToolContentItem(item: unknown): Promise<CordisLlmContentBlock> {
  if (!isRecord(item)) {
    return { type: 'text', text: '' };
  }
  if (item.type === 'text' && typeof item.text === 'string') {
    return { type: 'text', text: item.text };
  }
  if (item.type === 'file-data' || item.type === 'image-data') {
    return convertFilePartToBlock({
      mediaType: typeof item.mediaType === 'string' ? item.mediaType : undefined,
      data: item.data,
      filename: typeof item.filename === 'string' ? item.filename : undefined,
    });
  }
  return { type: 'text', text: `[附件内容不可用：${String(item.type ?? 'unknown')}]` };
}
