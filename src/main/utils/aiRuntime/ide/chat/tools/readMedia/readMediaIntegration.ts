/**
 * readMediaIntegration — read 媒体目标编排层。
 * 解析 PDF/归档目标并交给模型；超大结果写临时文档供 read 回读。
 */

import { isAbsolute, join, basename } from 'node:path';

import {
  buildImageToolResultContent,
  VIEW_IMAGE_MAX_BYTES,
  type ImageToolResultContent,
} from '../../viewImageCore';
import { READ_OUTPUT_MAX_CHARS } from '../../workspaceToolsCore';
import { parseJsonReadRequest } from '../jsonQueryCore';
import { renderJsonQueryRead } from '../jsonReadIntegration';
import {
  formatByteSize,
  isBinaryBuffer,
  renderArchiveBinaryNotice,
  renderArchiveMemberList,
  renderArchiveMemberText,
} from './archiveReadCore';
import { listArchiveMembers, readArchiveMember } from './archiveReadService';
import { formatMediaReadFailure } from './mediaReadCoreTypes';
import { parseMediaReadTarget } from './mediaReadTargetCore';
import { renderPdfPageImage } from './pdfPageImageService';
import { renderPdfText } from './pdfTextCore';
import { extractPdfText } from './pdfTextService';
import { TempDocumentStore, type TempDocumentCleanupResult } from './tempDocumentStore';

/** 临时文档相对目录（工作区相对路径，落在 read 白名单内） */
export const MEDIA_DOCUMENT_REL_DIR = '.yuna/local/media-docs';

/** 媒体读取输出：文本说明或图像多模态内容 */
export type MediaReadOutput = string | ImageToolResultContent;

/** 编排入参 */
export interface MediaReadContext {
  /** 工作区根 */
  workspaceRoot: string;
  /** read 原始目标（含归档成员后缀） */
  targetPath: string;
  /** 输出字符上限（缺省复用 read 统一预算） */
  maxOutputChars?: number;
}

/** 把目标路径解析为绝对路径 */
function resolveTargetPath(workspaceRoot: string, filePath: string): string {
  return isAbsolute(filePath) ? filePath : join(workspaceRoot, filePath);
}

/** 创建临时文档存储（工作区相对目录内，展示路径同为工作区相对路径） */
function createDocumentStore(workspaceRoot: string): TempDocumentStore {
  return new TempDocumentStore({
    rootDir: join(workspaceRoot, ...MEDIA_DOCUMENT_REL_DIR.split('/')),
    displayPrefix: MEDIA_DOCUMENT_REL_DIR,
  });
}

/**
 * 交付文本：未超上限直接返回；超限时先写临时文档再返回预览与工作区相对路径。
 * 临时文档写入失败时降级为截断预览，不影响本次读取。
 */
async function deliverText(input: {
  text: string;
  workspaceRoot: string;
  suggestedName: string;
  maxOutputChars: number;
}): Promise<string> {
  if (input.text.length <= input.maxOutputChars) {
    return input.text;
  }
  const preview = input.text.slice(0, input.maxOutputChars);
  try {
    const store = createDocumentStore(input.workspaceRoot);
    const ref = await store.create({ suggestedName: input.suggestedName, content: input.text });
    if (!ref) {
      return `${preview}\n\n[内容超过输出上限，临时文档写入失败；请缩小读取范围]`;
    }
    return (
      `${preview}\n\n[完整内容已存入临时文档]\nPath: ${ref.displayPath}\n` +
      `[${formatByteSize(ref.bytes)}，保留 24 小时；用 read 读取上述相对路径获取全文]`
    );
  } catch {
    return `${preview}\n\n[内容超过输出上限，临时文档写入失败；请缩小读取范围]`;
  }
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
        { sourceMediaType: 'application/pdf', displayMediaType: 'image/png' },
      );
    }
    if (target.kind === 'pdf') {
      const result = await extractPdfText({ filePath });
      if (!result.ok) {
        return formatMediaReadFailure(result);
      }
      return deliverText({
        text: renderPdfText({ sourceName: target.filePath, value: result.value }),
        workspaceRoot: context.workspaceRoot,
        suggestedName: `${basename(target.filePath)}.txt`,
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

/** 回收工作区临时媒体文档（TTL + 容量；失败不影响调用方） */
export async function cleanupWorkspaceTempDocuments(
  workspaceRoot: string,
): Promise<TempDocumentCleanupResult> {
  try {
    return await createDocumentStore(workspaceRoot).cleanup();
  } catch {
    return { removed: [], failed: [], scanned: 0 };
  }
}


