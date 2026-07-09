import { readFile } from 'node:fs/promises';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

const VISION_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/bmp']);

type SendWithMediaItem = {
  filePath: string;
  mimeType: string;
  fileName: string;
};

type SendWithMediaBody = {
  sessionKey: string;
  message: string;
  deliver?: boolean;
  idempotencyKey?: string;
  media?: SendWithMediaItem[];
  skills?: string[];
};

/** 构建 Gateway chat.send 参数，确保媒体文件真实传递给运行时 */
async function buildSendWithMediaParams(body: SendWithMediaBody): Promise<Record<string, unknown>> {
  let message = body.message;
  const imageAttachments: Array<Record<string, unknown>> = [];
  const fileReferences: string[] = [];

  for (const media of body.media ?? []) {
    if (!media.filePath || !media.mimeType) continue;
    fileReferences.push(`[media attached: ${media.filePath} (${media.mimeType}) | ${media.filePath}]`);
    if (VISION_MIME_TYPES.has(media.mimeType)) {
      const fileBuffer = await readFile(media.filePath);
      imageAttachments.push({
        content: fileBuffer.toString('base64'),
        mimeType: media.mimeType,
        fileName: media.fileName,
      });
    }
  }

  if (fileReferences.length > 0) {
    const refs = fileReferences.join('\n');
    message = message ? `${message}\n\n${refs}` : refs;
  }

  const params: Record<string, unknown> = {
    ...body,
    message,
  };
  delete params.media;

  if (imageAttachments.length > 0) {
    params.attachments = imageAttachments;
  }

  return params;
}

/** 发送带媒体的聊天消息（通过 Gateway chat.send 发送） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
  try {
    const params = await buildSendWithMediaParams((requestBody.body || {}) as SendWithMediaBody);
    const result = await manager.rpc('chat.send', params, 120000);
    return { success: true, result };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
