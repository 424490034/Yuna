/**
 * 会话 EPUB 导出服务
 *
 * 口径：
 * - 先收集子会话与附件，再按体积上限构建 EPUB 包；
 * - 附件小图作为包内资源写入，章节用相对路径引用；
 * - 写盘后立即回读校验，结构非法时删除半成品并抛错。
 */

import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';

import { buildSessionEpub, type EpubAttachmentInput, type EpubSessionMessage } from './epubBuildCore';
import { readEpubPackage } from './epubReadbackCore';
import {
  collectAttachments,
  collectSubSessions,
  composeSessionHtmlMessages,
  type HtmlAttachment,
  type HtmlSubSession,
} from './htmlSessionCollectCore';
import type { HtmlSessionMessage } from './htmlSessionCore';

/** 导出请求 */
export interface ExportSessionEpubFileInput {
  /** 目标文件路径 */
  filePath: string;
  /** 标题 */
  title: string;
  /** 主消息（已脱敏） */
  messages: readonly HtmlSessionMessage[];
  /** 子会话目录（可选） */
  subSessionDirectory?: string;
  /** 工作区根（附件收集，可选） */
  workspaceRoot?: string;
  /** 体积上限（缺省 2 MiB） */
  maxBytes?: number;
  /** 文本脱敏函数（作用于子会话与附件名） */
  sanitizeText?: (text: string) => string;
  /** 单文件内联图片上限（字节） */
  inlineMaxBytes?: number;
}

/** 导出结论 */
export interface ExportSessionEpubFileResult {
  /** 写出字节数 */
  bytes: number;
  /** 章节数 */
  chapterCount: number;
  /** 子会话数量 */
  subSessionCount: number;
  /** 附件数量 */
  attachmentCount: number;
  /** 包内资源数量 */
  resources: number;
  /** 是否通过回读校验 */
  verified: boolean;
}

/** 解析 data URL */
function parseImageDataUrl(value: string): EpubAttachmentInput | null {
  const matched = /^data:([^;]+);base64,(.*)$/s.exec(value);
  if (!matched) {
    return null;
  }
  try {
    return {
      name: 'attachment',
      mimeType: matched[1],
      data: Buffer.from(matched[2], 'base64'),
    };
  } catch {
    return null;
  }
}

/** 从附件收集图片资源 */
function toImageResources(attachments: readonly HtmlAttachment[]): EpubAttachmentInput[] {
  const resources: EpubAttachmentInput[] = [];
  for (const attachment of attachments) {
    if (!attachment.imageDataUrl) {
      continue;
    }
    const resource = parseImageDataUrl(attachment.imageDataUrl);
    if (resource) {
      resources.push({ ...resource, name: attachment.name });
    }
  }
  return resources;
}

/** 转为 EPUB 消息（去掉内联图片地址，图片改走包内资源） */
function toEpubMessages(messages: readonly HtmlSessionMessage[]): EpubSessionMessage[] {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
    ...(message.at ? { at: message.at } : {}),
  }));
}

/**
 * 导出会话 EPUB 文件
 *
 * @param input 导出请求
 * @returns 导出结论
 */
export async function exportSessionEpubFile(
  input: ExportSessionEpubFileInput,
): Promise<ExportSessionEpubFileResult> {
  const subSessions: HtmlSubSession[] = input.subSessionDirectory
    ? await collectSubSessions({
        directory: input.subSessionDirectory,
        sanitizeText: input.sanitizeText,
      })
    : [];
  const attachments: HtmlAttachment[] = input.workspaceRoot
    ? await collectAttachments({
        workspaceRoot: input.workspaceRoot,
        messages: input.messages,
        sanitizeText: input.sanitizeText,
        inlineMaxBytes: input.inlineMaxBytes,
      })
    : [];
  const composed = composeSessionHtmlMessages({
    messages: input.messages,
    subSessions,
    attachments,
  });
  const resources = toImageResources(attachments);
  const buffer = buildSessionEpub(toEpubMessages(composed), input.title, {
    maxBytes: input.maxBytes,
    attachments: resources,
  });
  const report = readEpubPackage(buffer);
  if (!report.ok) {
    throw new Error(`EPUB 导出校验失败：${report.errors.join('; ')}`);
  }
  await writeAtomically(input.filePath, buffer);
  return {
    bytes: buffer.length,
    chapterCount: report.chapters.length,
    subSessionCount: subSessions.length,
    attachmentCount: attachments.length,
    resources: report.resources.length,
    verified: true,
  };
}

/** 原子写入（临时文件 + 改名） */
async function writeAtomically(filePath: string, buffer: Buffer): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.tmp-${randomUUID()}`,
  );
  try {
    await writeFile(tempPath, buffer);
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
