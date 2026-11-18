/**
 * 会话 HTML 导出服务
 *
 * 口径：
 * - 先收集子会话与附件，再按体积上限流式写入目标文件；
 * - 任一写入失败都删除半成品文件，避免留下不可用导出；
 * - 调用方负责传入已脱敏的主消息与脱敏函数。
 */

import { mkdir, open, readFile, rm } from 'node:fs/promises';
import * as path from 'node:path';

import {
  collectAttachments,
  collectSubSessions,
  composeSessionHtmlMessages,
  type HtmlAttachment,
  type HtmlSubSession,
} from './htmlSessionCollectCore';
import type { HtmlSessionMessage } from './htmlSessionCore';
import { writeSessionHtmlStream } from './htmlStreamCore';
import { verifySessionHtml } from './htmlVerifyCore';

/** 导出请求 */
export interface ExportSessionHtmlFileInput {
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
export interface ExportSessionHtmlFileResult {
  /** 写出字节数 */
  bytes: number;
  /** 省略消息条数 */
  omitted: number;
  /** 是否命中体积上限 */
  sizeLimited: boolean;
  /** 子会话数量 */
  subSessionCount: number;
  /** 附件数量 */
  attachmentCount: number;
  /** 是否通过回读校验 */
  verified: boolean;
}

/**
 * 导出会话 HTML 文件
 *
 * @param input 导出请求
 * @returns 导出结论
 */
export async function exportSessionHtmlFile(
  input: ExportSessionHtmlFileInput,
): Promise<ExportSessionHtmlFileResult> {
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

  await mkdir(path.dirname(input.filePath), { recursive: true });
  const handle = await open(input.filePath, 'w');
  try {
    const result = await writeSessionHtmlStream({
      messages: composed,
      title: input.title,
      maxBytes: input.maxBytes,
      sink: {
        async write(chunk: string): Promise<void> {
          await handle.write(chunk);
        },
      },
    });
    await handle.close();
    const html = await readFile(input.filePath, 'utf8');
    const report = verifySessionHtml(html, { maxBytes: input.maxBytes });
    if (!report.ok) {
      throw new Error(`HTML 导出校验失败：${report.errors.join('; ')}`);
    }
    return {
      ...result,
      subSessionCount: subSessions.length,
      attachmentCount: attachments.length,
      verified: true,
    };
  } catch (error) {
    await handle.close().catch(() => undefined);
    await rm(input.filePath, { force: true }).catch(() => undefined);
    throw error;
  }
}
