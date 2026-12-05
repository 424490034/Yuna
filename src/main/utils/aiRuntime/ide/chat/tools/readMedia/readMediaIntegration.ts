/**
 * readMediaIntegration — read 媒体目标编排层。
 * 解析 PDF/归档/Office 目标并交给模型；超大结果写临时文档供 read 回读。
 */

import { isAbsolute, join, basename } from 'node:path';

import {
  buildImageToolResultContent,
  VIEW_IMAGE_MAX_BYTES,
  type ImageToolResultContent,
} from '../../viewImageCore';
import { READ_OUTPUT_MAX_CHARS } from '../../workspaceToolsCore';
import { extractOfficeDocument } from '../../../docs/officeDocService';
import { parseJsonReadRequest } from '../jsonQueryCore';
import { renderJsonQueryRead } from '../jsonReadIntegration';
import {
  isBinaryBuffer,
  renderArchiveBinaryNotice,
  renderArchiveMemberList,
  renderArchiveMemberText,
} from './archiveReadCore';
import { listArchiveMembers, readArchiveMember } from './archiveReadService';
import { formatMediaReadFailure } from './mediaReadCoreTypes';
import { parseMediaReadTarget } from './mediaReadTargetCore';
import { deliverText } from './mediaTextDelivery';
import { renderPdfPageImage } from './pdfPageImageService';
import { renderPdfMarkdown } from './pdfMarkdownCore';
import { renderPdfText } from './pdfTextCore';
import { extractPdfText } from './pdfTextService';

export { MEDIA_DOCUMENT_REL_DIR, cleanupWorkspaceTempDocuments } from './mediaTextDelivery';

/** 媒体读取返回的文本说明或图像多模态内容 */
export type MediaReadOutput = string | ImageToolResultContent;

/** 读取上下文 */
export interface MediaReadContext {
  /** 工作区根 */
  workspaceRoot: string;
  /** read 原始目标（含归档成员后缀） */
  targetPath: string;
  /** 输出字符上限（缺省沿用 read 统一预算） */
  maxOutputChars?: number;
}

/** 目标路径解析为绝对路径 */
function resolveTargetPath(workspaceRoot: string, filePath: string): string {
  return isAbsolute(filePath) ? filePath : join(workspaceRoot, filePath);
}
/**
 * 读取媒体目标。
 * 返回 null 表示目标不是 PDF/归档，调用方继续原读取管道；
 * 媒体目标无论成功失败均返回文本，不再回落。
 */
export async function readMediaTarget(
  context: MediaReadContext,
): Promise<MediaReadOutput | null> {
  const target = parseMediaReadTarget(context.targetPath);
  if (!target) {
    return null;
  }
  const maxOutputChars = Math.max(1_000, context.maxOutputChars ?? READ_OUTPUT_MAX_CHARS);
  const filePath = resolveTargetPath(context.workspaceRoot, target.filePath);
  try {
    if (target.kind === 'pdf-page') {
      // info 单页有界渲染：只取请求页，输出长边与体积均有上限
      const rendered = await renderPdfPageImage({
        filePath,
        page: target.page,
        maxBytes: VIEW_IMAGE_MAX_BYTES,
      });
      if (!rendered.ok) {
        return formatMediaReadFailure({
          ok: false,
          errorKind:
            rendered.kind === 'renderer-missing'
              ? 'pdf_renderer_unavailable'
              : rendered.kind === 'out-of-range'
                ? 'pdf_page_out_of_range'
                : rendered.kind === 'file-missing'
                  ? 'pdf_file_not_found'
                  : rendered.kind === 'file-too-large'
                    ? 'pdf_file_too_large'
                    : rendered.kind === 'timeout'
                      ? 'pdf_timeout'
                      : rendered.kind === 'page-not-found'
                        ? 'pdf_page_not_found'
                        : rendered.kind === 'corrupt'
                          ? 'pdf_corrupt'
                          : rendered.kind === 'encrypted'
                            ? 'pdf_encrypted'
                            : rendered.kind === 'too-large'
                              ? 'pdf_page_too_large'
                              : 'pdf_page_render_failed',
          message: rendered.message,
        });
      }
      return buildImageToolResultContent(
        `${target.filePath}:page-${target.page}`,
        rendered.png.toString('base64'),
        {
          sourceMediaType: 'application/pdf',
          displayMediaType: 'image/png',
          mediaPath: filePath,
          displayTargets: [`${target.filePath}:page-${target.page}`],
        },
      );
    }
    if (target.kind === 'pdf') {
      const result = await extractPdfText({ filePath });
      if (!result.ok) {
        return formatMediaReadFailure(result);
      }
      // info 默认输出带页分隔的 Markdown；结构化结果为空时回退原始文本
      const markdown = renderPdfMarkdown({
        sourceName: target.filePath,
        value: result.value,
      });
      const text =
        markdown.trim().length > 0
          ? markdown
          : renderPdfText({ sourceName: target.filePath, value: result.value });
      return deliverText({
        text,
        workspaceRoot: context.workspaceRoot,
        suggestedName: `${basename(target.filePath)}.md`,
        maxOutputChars,
      });
    }
    if (target.kind === 'office') {
      const result = await extractOfficeDocument({
        filePath,
        format: target.format,
      });
      if (!result.ok) {
        return formatMediaReadFailure(result);
      }
      return deliverText({
        text: `Office document: ${target.filePath} (${result.value.format})\n\n${result.value.markdown}`,
        workspaceRoot: context.workspaceRoot,
        suggestedName: `${basename(target.filePath)}.md`,
        maxOutputChars,
      });
    }
    if (target.kind === 'archive-list') {
      const result = await listArchiveMembers({ filePath, format: target.format });
      if (!result.ok) {
        return formatMediaReadFailure(result);
      }
      return deliverText({
        text: renderArchiveMemberList({
          archiveName: target.filePath,
          format: target.format,
          members: result.value.members,
          truncated: result.value.truncated,
        }),
        workspaceRoot: context.workspaceRoot,
        suggestedName: `${basename(target.filePath)}.list.txt`,
        maxOutputChars,
      });
    }
    const literal = await readArchiveMember({
      filePath,
      format: target.format,
      memberName: target.member,
    });
    let result = literal;
    let jsonQuery: { text: string; member: string; request: ReturnType<typeof parseJsonReadRequest> } | null = null;
    if (!literal.ok && literal.errorKind === 'member_not_found' && target.member.includes('?')) {
      const queryIndex = target.member.indexOf('?');
      const baseMember = target.member.slice(0, queryIndex);
      const request = parseJsonReadRequest(`${target.filePath}:${target.member}`);
      if (baseMember && request) {
        const base = await readArchiveMember({
          filePath,
          format: target.format,
          memberName: baseMember,
        });
        if (base.ok && !isBinaryBuffer(base.value.buffer)) {
          result = base;
          jsonQuery = { text: base.value.buffer.toString('utf8'), member: base.value.member.name, request };
        }
      }
    }
    if (!result.ok) {
      return formatMediaReadFailure(result);
    }
    if (isBinaryBuffer(result.value.buffer)) {
      return renderArchiveBinaryNotice({
        archiveName: target.filePath,
        memberName: result.value.member.name,
        bytes: result.value.buffer.length,
      });
    }
    if (jsonQuery?.request) {
      const rendered = renderJsonQueryRead({
        text: jsonQuery.text,
        filePath: `${target.filePath}:${jsonQuery.member}`,
        request: jsonQuery.request,
      });
      if (rendered.error) {
        return rendered.error;
      }
      return deliverText({
        text: rendered.text,
        workspaceRoot: context.workspaceRoot,
        suggestedName: `${basename(jsonQuery.member)}.json.txt`,
        maxOutputChars,
      });
    }
    return deliverText({
      text: renderArchiveMemberText({
        archiveName: target.filePath,
        memberName: result.value.member.name,
        text: result.value.buffer.toString('utf8'),
        bytes: result.value.buffer.length,
        truncated: false,
      }),
      workspaceRoot: context.workspaceRoot,
      suggestedName: `${basename(result.value.member.name)}.txt`,
      maxOutputChars,
    });
  } catch (error) {
    return `error read_failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

