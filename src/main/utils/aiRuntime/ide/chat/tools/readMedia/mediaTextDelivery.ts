/**
 * mediaTextDelivery — 媒体文本交付与临时文档回收。
 *
 * 文本超过预算时写入工作区临时文档并返回可回读路径；
 * 临时文档按 TTL/容量回收，失败不影响本次读取。
 */

import { basename, join } from 'node:path';

import { READ_OUTPUT_MAX_CHARS } from '../../workspaceToolsCore';
import { formatByteSize } from './archiveReadCore';
import { TempDocumentStore, type TempDocumentCleanupResult } from './tempDocumentStore';

/** 临时文档相对目录（工作区相对路径，落在 read 白名单内） */
export const MEDIA_DOCUMENT_REL_DIR = '.yuna/local/media-docs';

/** 创建临时文档存储（路径限定在工作区内，展示路径同为工作区相对路径） */
function createDocumentStore(workspaceRoot: string): TempDocumentStore {
  return new TempDocumentStore({
    rootDir: join(workspaceRoot, ...MEDIA_DOCUMENT_REL_DIR.split('/')),
    displayPrefix: MEDIA_DOCUMENT_REL_DIR,
  });
}

/**
 * 交付文本：未超预算直接返回，超预算时写入临时文档再返回预览与工作区相对路径。
 * 临时文档写入失败时仅作为截断预览返回，不影响本次读取。
 */
export async function deliverText(input: {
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
      return `${preview}\n\n[内容超过返回预算，临时文档写入失败，请缩小读取范围]`;
    }
    return (
      `${preview}\n\n[完整内容已存入临时文档]\nPath: ${ref.displayPath}\n` +
      `[${formatByteSize(ref.bytes)}，将在 24 小时后清理；可用 read 读取该路径获取全文]`
    );
  } catch {
    return `${preview}\n\n[内容超过返回预算，临时文档写入失败，请缩小读取范围]`;
  }
}

/** 交付时的建议文件名（保留原扩展名语义） */
export function suggestedDocumentName(filePath: string, suffix: string): string {
  return `${basename(filePath)}${suffix}`;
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

/** 默认交付字符预算 */
export const DEFAULT_MEDIA_OUTPUT_CHARS = READ_OUTPUT_MAX_CHARS;
