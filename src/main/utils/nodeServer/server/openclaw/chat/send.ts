import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { readFile, access } from 'fs/promises';
import { warn } from '../../../../openclaw/utils/logger';

/** 支持视觉处理的图片 MIME 类型集合 */
const VISION_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/bmp',
  'image/webp',
]);

/** 图片附件接口定义 */
interface ImageAttachment {
  content: string;
  mimeType: string;
  fileName?: string;
}

/** 发送聊天消息请求体类型（与 Gateway chat.send RPC 一致） */
interface SendChatRequestBody {
  sessionKey: string;
  message: string;
  deliver?: boolean;
  idempotencyKey?: string;
  images?: string[];
  skills?: string[];
}

/** 根据文件扩展名获取 MIME 类型 */
function getMimeTypeFromPath(filePath: string): string {
  const ext = filePath.toLowerCase().split('.').pop() || '';
  const mimeMap: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
  };
  return mimeMap[ext] || 'application/octet-stream';
}

/** 从文件路径中提取文件名 */
function getFileNameFromPath(filePath: string): string {
  return filePath.split(/[/\\]/).pop() || filePath;
}

/** 检查文件是否存在 */
async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** 发送聊天消息（支持图片附件，与 YuanX chat.send RPC 一致） */
export default async function ({
  requestBody,
}: LogicFuncProps<SendChatRequestBody, unknown>) {
  const { sessionKey, message, deliver, idempotencyKey, images, skills } =
    requestBody.body;
  const manager = getGatewayManager();

  if (!manager.isConnected()) {
    return { success: false, error: 'Gateway 未连接' };
  }

  let content = message;
  const imageAttachments: ImageAttachment[] = [];
  const fileReferences: string[] = [];

  if (images && images.length > 0) {
    for (const imagePath of images) {
      const exists = await fileExists(imagePath);
      if (!exists) {
        warn(`[chat:send] 图片文件不存在: ${imagePath}`);
        continue;
      }

      const mimeType = getMimeTypeFromPath(imagePath);
      const fileName = getFileNameFromPath(imagePath);

      fileReferences.push(
        `[media attached: ${imagePath} (${mimeType}) | ${imagePath}]`,
      );

      if (VISION_MIME_TYPES.has(mimeType)) {
        const fileBuffer = await readFile(imagePath);
        const base64Data = fileBuffer.toString('base64');
        imageAttachments.push({
          content: base64Data,
          mimeType,
          fileName,
        });
      }
    }
  }

  if (fileReferences.length > 0) {
    const refs = fileReferences.join('\n');
    content = content ? `${content}\n\n${refs}` : refs;
  }

  const rpcParams: Record<string, unknown> = {
    sessionKey,
    message: content,
    deliver: deliver ?? false,
  };

  if (idempotencyKey) {
    rpcParams.idempotencyKey = idempotencyKey;
  }

  if (imageAttachments.length > 0) {
    rpcParams.files = imageAttachments;
  }

  if (skills && skills.length > 0) {
    rpcParams.skills = skills;
  }

  try {
    const result = await manager.rpc('chat.send', rpcParams);
    return result;
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
