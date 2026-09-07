import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * OpenClaw 风格的工具返回内容块（最小子集）
 */
export type OpenClawToolContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

/**
 * OpenClaw 风格的工具返回结构（content/details）
 */
export type OpenClawToolResult = {
  content: OpenClawToolContentPart[];
  details: unknown;
};

/**
 * 将任意 payload 以 JSON 文本形式返回（openclaw jsonResult 兼容格式）
 */
export function jsonResult(payload: unknown): OpenClawToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    details: payload,
  };
}

/**
 * 解析 FILE:/MEDIA: 引用，返回绝对路径与 kind
 */
export function parseFileRef(
  ref: string,
): { kind: 'FILE' | 'MEDIA'; absolutePath: string } | null {
  const trimmed = ref.trim();
  if (trimmed.startsWith('FILE:')) {
    return { kind: 'FILE', absolutePath: trimmed.slice('FILE:'.length) };
  }
  if (trimmed.startsWith('MEDIA:')) {
    return { kind: 'MEDIA', absolutePath: trimmed.slice('MEDIA:'.length) };
  }
  return null;
}

/**
 * 根据扩展名推断图片 mime
 */
export function resolveImageMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

/**
 * 从本地文件构建 OpenClaw image 结果（文本 + image block）
 */
export async function imageResultFromFile(params: {
  fileRefText: string;
  absolutePath: string;
  mimeType?: string;
  extraText?: string;
  details: Record<string, unknown>;
  maxInlineBytes?: number;
}): Promise<OpenClawToolResult> {
  const maxInlineBytes =
    typeof params.maxInlineBytes === 'number' && Number.isFinite(params.maxInlineBytes)
      ? Math.max(0, Math.floor(params.maxInlineBytes))
      : 2 * 1024 * 1024;

  const buf = await fs.readFile(params.absolutePath);
  const mimeType = params.mimeType ?? resolveImageMimeType(params.absolutePath);

  const content: OpenClawToolContentPart[] = [
    { type: 'text', text: params.extraText ?? params.fileRefText },
  ];
  if (buf.length <= maxInlineBytes) {
    content.push({
      type: 'image',
      data: buf.toString('base64'),
      mimeType,
    });
  }
  return {
    content,
    details: { path: params.absolutePath, ...params.details },
  };
}

