/**
 * 会话 HTML 导出：子会话与附件收集
 *
 * 口径：
 * - 子会话来自线程产物目录下的 transcript 文件，逐条读取并应用文本脱敏；
 * - 附件只接受工作区内 `.yuna/attachments` 虚拟路径，拒绝目录逃逸；
 * - 小图片内联为 data URL，其余附件只保留名称、相对路径与体积。
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';

import { isVirtualAttachmentRef } from '../chat/attachmentRefTextCore';
import type { HtmlSessionMessage } from './htmlSessionCore';

/** transcript 文件后缀 */
const TRANSCRIPT_SUFFIX = '.transcript.md';

/** 附件引用匹配（仅虚拟相对路径） */
const ATTACHMENT_REF_RE = /\.yuna\/(?:ide-)?attachments\/[^\s"'<>()]+/g;

/** 默认内联图片体积上限（256 KiB） */
const DEFAULT_INLINE_MAX_BYTES = 256 * 1024;

/** 子会话摘要 */
export interface HtmlSubSession {
  /** 稳定 id（文件名） */
  id: string;
  /** 展示标题 */
  title: string;
  /** 正文 */
  content: string;
  /** 修改时间（毫秒） */
  at?: number;
}

/** 附件摘要 */
export interface HtmlAttachment {
  /** 展示名称 */
  name: string;
  /** 工作区内相对路径 */
  relativePath: string;
  /** 字节数 */
  bytes: number;
  /** MIME 类型 */
  mimeType: string;
  /** 小图片内联数据地址 */
  imageDataUrl?: string;
}

/** 扩展名到 MIME 的映射 */
const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};

/** 读取 MIME 类型 */
function mimeTypeOf(file: string): string {
  return MIME_BY_EXT[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/** 判断是否图片 MIME */
function isImageMime(mime: string): boolean {
  return mime.startsWith('image/');
}

/** 判断路径是否位于根目录内 */
function isInsideRoot(root: string, target: string): boolean {
  const normalizedRoot = path.resolve(root).toLowerCase();
  const normalizedTarget = path.resolve(target).toLowerCase();
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}${path.sep}`);
}

/**
 * 收集子会话 transcript
 *
 * @param input 目录与脱敏函数
 * @returns 子会话列表（按标题排序）
 */
export async function collectSubSessions(input: {
  directory: string;
  sanitizeText?: (text: string) => string;
}): Promise<HtmlSubSession[]> {
  let names: string[];
  try {
    names = await readdir(input.directory);
  } catch {
    return [];
  }
  const sanitize = input.sanitizeText ?? ((text: string) => text);
  const items: HtmlSubSession[] = [];
  for (const name of names) {
    if (!name.endsWith(TRANSCRIPT_SUFFIX)) {
      continue;
    }
    const file = path.join(input.directory, name);
    try {
      const info = await stat(file);
      if (!info.isFile()) {
        continue;
      }
      const raw = await readFile(file, 'utf8');
      const content = sanitize(raw.trim());
      if (!content) {
        continue;
      }
      const title = name.slice(0, -TRANSCRIPT_SUFFIX.length);
      items.push({ id: name, title: sanitize(title), content, at: info.mtimeMs });
    } catch {
      // 单个 transcript 读取失败时跳过，不影响其余收集
    }
  }
  return items.sort((left, right) => left.title.localeCompare(right.title));
}

/**
 * 收集消息引用的附件
 *
 * @param input 工作区、消息与内联上限
 * @returns 附件列表（按名称排序，按路径去重）
 */
export async function collectAttachments(input: {
  workspaceRoot: string;
  messages: readonly { content: string }[];
  sanitizeText?: (text: string) => string;
  inlineMaxBytes?: number;
}): Promise<HtmlAttachment[]> {
  const root = path.resolve(input.workspaceRoot);
  const sanitize = input.sanitizeText ?? ((text: string) => text);
  const inlineMaxBytes = input.inlineMaxBytes ?? DEFAULT_INLINE_MAX_BYTES;
  const seen = new Set<string>();
  const items: HtmlAttachment[] = [];
  for (const message of input.messages) {
    for (const match of message.content.matchAll(ATTACHMENT_REF_RE)) {
      const rawRef = match[0].replace(/^@/, '').replace(/[.,;:]+$/, '');
      if (!isVirtualAttachmentRef(rawRef) || rawRef.includes('..')) {
        continue;
      }
      const relativePath = rawRef.replace(/\\/g, '/');
      if (seen.has(relativePath)) {
        continue;
      }
      const file = path.resolve(root, relativePath);
      if (!isInsideRoot(root, file)) {
        continue;
      }
      try {
        const info = await stat(file);
        if (!info.isFile()) {
          continue;
        }
        const mimeType = mimeTypeOf(file);
        const attachment: HtmlAttachment = {
          name: sanitize(path.basename(file)),
          relativePath: sanitize(relativePath),
          bytes: info.size,
          mimeType,
        };
        if (isImageMime(mimeType) && info.size <= inlineMaxBytes) {
          const bytes = await readFile(file);
          attachment.imageDataUrl = `data:${mimeType};base64,${bytes.toString('base64')}`;
        }
        seen.add(relativePath);
        items.push(attachment);
      } catch {
        // 文件不存在或无权限时跳过
      }
    }
  }
  return items.sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * 把子会话与附件装配为可渲染消息
 *
 * @param input 主消息、子会话与附件
 * @returns 追加了子会话与附件说明的消息序列
 */
export function composeSessionHtmlMessages(input: {
  messages: readonly HtmlSessionMessage[];
  subSessions?: readonly HtmlSubSession[];
  attachments?: readonly HtmlAttachment[];
}): HtmlSessionMessage[] {
  const out: HtmlSessionMessage[] = [...input.messages];
  for (const sub of input.subSessions ?? []) {
    out.push({
      role: 'subagent',
      content: `子会话：${sub.title}\n\n${sub.content}`,
      ...(sub.at ? { at: sub.at } : {}),
    });
  }
  for (const attachment of input.attachments ?? []) {
    out.push({
      role: 'attachment',
      content:
        `附件：${attachment.name}\n` +
        `路径：${attachment.relativePath}\n` +
        `大小：${attachment.bytes} 字节（${attachment.mimeType}）`,
      ...(attachment.imageDataUrl ? { imageDataUrl: attachment.imageDataUrl } : {}),
    });
  }
  return out;
}
