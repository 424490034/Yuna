/** DSH 官方 prompt 内容向 IDE 持久消息片段的转换。 */
import type { ImageRefPart, UserMessagePart } from '../../../../../../../agent-chat/src/utils/messageParts';
import { deriveContentFromParts } from '../../../../../../../agent-chat/src/utils/messageParts';
import type { DshFileAttachmentRef, DshImageAttachmentRef } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';
import { readDshUploadedAttachment } from '../../../../../../../agent-chat/src/extensions/dshRuntime/inputTriggers/dshUploadedAttachmentRegistry';

export type DshImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export type DshPromptContentPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly mediaType: DshImageMediaType; readonly data: string; readonly name?: string }
  | { readonly type: 'file'; readonly receiptId: string };

export interface SavedDshPromptImage {
  readonly relPath: string;
  readonly attachmentId: string;
  readonly name: string;
  readonly imageMeta: {
    readonly mimeType: DshImageMediaType;
    readonly sizeBytes: number;
    readonly width: number;
    readonly height: number;
    readonly sha256: string;
  };
}

export interface DshPromptContentHost {
  saveImage(input: { readonly data: string; readonly mediaType: DshImageMediaType; readonly fileName: string }): Promise<unknown>;
}

export class DshPromptContentError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = 'DshPromptContentError'; this.code = code; }
}

const IMAGE_TYPES = new Set<DshImageMediaType>(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const SHA256_RE = /^[a-f0-9]{64}$/iu;
const BASE64_RE = /^[a-z0-9+/]*={0,2}$/iu;

/** 校验插件传入的公开 prompt 片段，不接受未经声明的字段代替必需内容。 */
export function normalizeDshPromptContent(raw: readonly unknown[]): DshPromptContentPart[] {
  if (!Array.isArray(raw)) throw new DshPromptContentError('invalid-prompt-content', 'prompt content must be an array');
  if (raw.length === 0) throw new DshPromptContentError('empty-prompt-content', 'prompt content cannot be empty');
  return raw.map((value, index): DshPromptContentPart => {
    if (!value || typeof value !== 'object') throw new DshPromptContentError('invalid-prompt-content', `content[${index}] is invalid`);
    const part = value as Record<string, unknown>;
    if (part.type === 'text') {
      if (typeof part.text !== 'string') throw new DshPromptContentError('invalid-prompt-content', `content[${index}].text is required`);
      return { type: 'text', text: part.text };
    }
    if (part.type === 'image') {
      const mediaType = part.mediaType;
      const data = part.data;
      if (typeof mediaType !== 'string' || !IMAGE_TYPES.has(mediaType as DshImageMediaType)
        || typeof data !== 'string' || !isValidBase64(data)
        || (part.name !== undefined && typeof part.name !== 'string')) {
        throw new DshPromptContentError('invalid-prompt-image', `content[${index}] is not a valid image`);
      }
      return { type: 'image', mediaType: mediaType as DshImageMediaType, data,
        ...(typeof part.name === 'string' ? { name: part.name } : {}) };
    }
    if (part.type === 'file') {
      if (typeof part.receiptId !== 'string' || !part.receiptId.trim()) {
        throw new DshPromptContentError('invalid-prompt-file', `content[${index}].receiptId is required`);
      }
      return { type: 'file', receiptId: part.receiptId.trim() };
    }
    throw new DshPromptContentError('invalid-prompt-content', `content[${index}] uses an unknown type`);
  });
}

function isValidBase64(value: string): boolean {
  if (!value || value.length % 4 !== 0 || !BASE64_RE.test(value)) return false;
  return value.indexOf('=') === -1 || value.indexOf('=') >= value.length - 2;
}

function imageFileName(mediaType: DshImageMediaType): string {
  return { 'image/png': 'image.png', 'image/jpeg': 'image.jpg', 'image/webp': 'image.webp', 'image/gif': 'image.gif' }[mediaType];
}

function cleanFileName(value: string | undefined, mediaType: DshImageMediaType): string {
  // eslint-disable-next-line no-control-regex
  const leaf = (value ?? '').replace(/\\/g, '/').split('/').pop()?.replace(/[\u0000-\u001f\u007f]+/gu, '').trim();
  return leaf ? leaf.slice(0, 255) : imageFileName(mediaType);
}

function assertSavedImage(value: unknown, expected: DshImageMediaType): SavedDshPromptImage {
  if (!value || typeof value !== 'object') {
    throw new DshPromptContentError('invalid-saved-image', 'saved image metadata is incomplete');
  }
  const saved = value as Record<string, unknown>;
  const rawMeta = saved.imageMeta;
  if (!rawMeta || typeof rawMeta !== 'object') {
    throw new DshPromptContentError('invalid-saved-image', 'saved image metadata is incomplete');
  }
  const meta = rawMeta as Record<string, unknown>;
  const sizeBytes = meta.sizeBytes;
  const width = meta.width;
  const height = meta.height;
  if (typeof saved.relPath !== 'string' || !saved.relPath.trim()
    || typeof saved.attachmentId !== 'string' || !saved.attachmentId.trim()
    || meta.mimeType !== expected || typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0
    || typeof width !== 'number' || !Number.isFinite(width) || width <= 0
    || typeof height !== 'number' || !Number.isFinite(height) || height <= 0
    || typeof meta.sha256 !== 'string' || !SHA256_RE.test(meta.sha256)) {
    throw new DshPromptContentError('invalid-saved-image', 'saved image metadata is incomplete');
  }
  return { relPath: saved.relPath, attachmentId: saved.attachmentId,
    name: cleanFileName(typeof saved.name === 'string' ? saved.name : undefined, expected),
    imageMeta: { mimeType: expected, sizeBytes, width, height, sha256: meta.sha256 } };
}

/** 将已校验内容转换为 IDE 消息片段，并保留原始顺序。 */
export async function mapDshPromptContent(
  content: readonly DshPromptContentPart[],
  host: DshPromptContentHost,
): Promise<{ readonly parts: UserMessagePart[]; readonly text: string; readonly attachments: readonly (DshImageAttachmentRef | DshFileAttachmentRef)[] }> {
  const parts: UserMessagePart[] = [];
  const attachments: (DshImageAttachmentRef | DshFileAttachmentRef)[] = [];
  for (const part of content) {
    if (part.type === 'text') {
      if (part.text.length > 0) parts.push({ kind: 'text', text: part.text });
      continue;
    }
    if (part.type === 'image') {
      const saved = assertSavedImage(await host.saveImage({
        data: part.data, mediaType: part.mediaType, fileName: cleanFileName(part.name, part.mediaType),
      }), part.mediaType);
      const image: ImageRefPart = { kind: 'image_ref', relPath: saved.relPath, attachmentId: saved.attachmentId,
        mimeType: saved.imageMeta.mimeType, sizeBytes: saved.imageMeta.sizeBytes,
        width: saved.imageMeta.width, height: saved.imageMeta.height, sha256: saved.imageMeta.sha256 };
      parts.push(image);
      attachments.push({ attachmentId: saved.attachmentId, mediaType: saved.imageMeta.mimeType,
        bytes: saved.imageMeta.sizeBytes, width: saved.imageMeta.width, height: saved.imageMeta.height, name: saved.name });
      continue;
    }
    const receipt = readDshUploadedAttachment(part.receiptId);
    if (!receipt) throw new DshPromptContentError('file-receipt-not-found', `file receipt "${part.receiptId}" is unavailable`);
    const file = receipt.file as Record<string, unknown>;
    const bytes = file.bytes;
    if (!receipt.relPath || file.attachmentId !== receipt.attachmentId || file.name !== receipt.name
      || typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
      throw new DshPromptContentError('invalid-file-receipt', `file receipt "${part.receiptId}" is invalid`);
    }
    parts.push({ kind: 'file_ref', relPath: receipt.relPath, attachmentId: receipt.attachmentId,
      label: receipt.name, sizeBytes: bytes });
    attachments.push({ attachmentId: receipt.attachmentId, name: receipt.name, bytes });
  }
  const hasContent = parts.some(part => part.kind !== 'text' || part.text.trim().length > 0);
  if (!hasContent) throw new DshPromptContentError('empty-prompt-content', 'prompt content cannot be empty');
  return { parts, text: deriveContentFromParts(parts), attachments };
}
