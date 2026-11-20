/**
 * mediaReadTargetCore — read 媒体目标解析纯核心
 * 支持三类目标：
 * - `<file>.pdf`：PDF 全文文本抽取；
 * - `<file>.zip` / `<file>.tar` / `<file>.tar.gz` / `<file>.tgz`：成员清单；
 * - `<archive>:<member>`：单成员读取。
 * 纯函数无 IO：文件存在性与内容读取由服务层完成。
 */

import type { ArchiveFormat, MediaReadTarget } from './mediaReadCoreTypes';
import { isValidPdfPage } from './pdfPageCore';

/** 归档后缀与格式（长后缀在前，避免 `.tar.gz` 被 `.tar` 提前命中） */
const ARCHIVE_SUFFIXES: ReadonlyArray<{ suffix: string; format: ArchiveFormat }> = [
  { suffix: '.tar.gz', format: 'tar' },
  { suffix: '.tgz', format: 'tar' },
  { suffix: '.tar', format: 'tar' },
  { suffix: '.zip', format: 'zip' },
  { suffix: '.asar', format: 'asar' },
  { suffix: '.iso', format: 'iso' },
];

/** Office 文档后缀 */
const OFFICE_SUFFIXES: ReadonlyArray<{
  suffix: string;
  format: 'docx' | 'xlsx' | 'pptx';
}> = [
  { suffix: '.docx', format: 'docx' },
  { suffix: '.xlsx', format: 'xlsx' },
  { suffix: '.pptx', format: 'pptx' },
];

/**
 * 按文件名后缀判定归档格式（仅扩展名，不读取内容）。
 * 无归档后缀时返回 null。
 */
export function detectArchiveFormatByName(filePath: string): ArchiveFormat | null {
  const lower = filePath.toLowerCase();
  for (const item of ARCHIVE_SUFFIXES) {
    if (lower.endsWith(item.suffix)) {
      return item.format;
    }
  }
  return null;
}

/**
 * 解析 read 目标字符串。
 * 归档成员使用 `:<member>` 后缀；成员名本身可包含冒号与斜杠。
 * 非媒体目标（普通文本、图片、内部 URL）返回 null，交回原读取管道。
 */
export function parseMediaReadTarget(rawPath: string): MediaReadTarget | null {
  if (!rawPath) {
    return null;
  }
  const lower = rawPath.toLowerCase();
  // PDF 页图选择器：`<file>.pdf:page-N` / `<file>.pdf:pN`（单页有界）
  const pageMatch = /^(.+\.pdf):(?:page[-_]?|p)(\d+)$/i.exec(rawPath);
  if (pageMatch) {
    const page = Number(pageMatch[2]);
    return isValidPdfPage(page)
      ? { kind: 'pdf-page', filePath: pageMatch[1], page }
      : null;
  }
  // PDF 仅识别整路径结尾形态；带其它后缀时交回原管道
  if (lower.endsWith('.pdf')) {
    return { kind: 'pdf', filePath: rawPath };
  }
  // Office 文档按扩展名分流到文本抽取
  for (const { suffix, format } of OFFICE_SUFFIXES) {
    if (lower.endsWith(suffix)) {
      return { kind: 'office', filePath: rawPath, format };
    }
  }
  // 归档后缀可能出现在目录名中：逐个出现位置检查其后是否紧跟结尾或成员分隔符
  for (const { suffix, format } of ARCHIVE_SUFFIXES) {
    let from = 0;
    while (from < lower.length) {
      const index = lower.indexOf(suffix, from);
      if (index < 0) {
        break;
      }
      const end = index + suffix.length;
      const rest = rawPath.slice(end);
      if (rest === '') {
        return { kind: 'archive-list', filePath: rawPath, format };
      }
      if (rest.startsWith(':')) {
        const member = rest.slice(1);
        const filePath = rawPath.slice(0, end);
        // 空成员名按整包清单处理，避免产生无意义的读取请求
        return member
          ? { kind: 'archive-member', filePath, format, member }
          : { kind: 'archive-list', filePath, format };
      }
      from = index + 1;
    }
  }
  return null;
}
