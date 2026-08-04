/**
 * 本地 HTML 浏览器工具
 * 将 workspace/attachment 文件引用解析为可在外部系统浏览器打开的 file:// URL
 */
import type { AttachmentFileRef, WorkspaceFileRef } from './host-api';
import { extnameOf, isHtmlPreviewExt } from './generated-files';

/** 本地 HTML 浏览器目标类型 */
export type LocalHtmlBrowserTarget =
  | { kind: 'attachment'; ref: AttachmentFileRef }
  | { kind: 'workspace'; ref: WorkspaceFileRef };

/** 将绝对路径转换为 file:// URL */
export function absolutePathToFileUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const absolutePath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  const encodedPath = absolutePath
    .split('/')
    .map((segment, index) => {
      if (index === 0) return '';
      if (index === 1 && /^[A-Za-z]:$/.test(segment)) return segment;
      return encodeURIComponent(segment);
    })
    .join('/');
  return `file://${encodedPath}`;
}

/** 根据目标类型和文件名解析本地 HTML 浏览器 URL */
export function localHtmlBrowserUrl(target: LocalHtmlBrowserTarget, name: string): string | null {
  if (!isHtmlPreviewExt(extnameOf(name))) return null;
  if (target.kind === 'workspace') {
    const root = target.ref.workspaceRoot.replace(/[\\/]+$/, '');
    const relativePath = target.ref.relativePath.replace(/^[\\/]+/, '');
    return absolutePathToFileUrl(`${root}/${relativePath}`);
  }
  try {
    const url = new URL(target.ref.uri);
    if (url.protocol !== 'file:') return null;
    if (!url.hostname) return url.href;
    if (url.hostname.toLowerCase() !== 'localhost') return null;
    return absolutePathToFileUrl(decodeURIComponent(url.pathname));
  } catch {
    return /^(?:[\\/]|[A-Za-z]:[\\/])/.test(target.ref.uri)
      ? absolutePathToFileUrl(target.ref.uri)
      : null;
  }
}

/** 根据文件预览目标解析 HTML 外部打开 URL */
export function htmlPreviewFileUrl(file: {
  attachmentFileRef?: AttachmentFileRef;
  workspaceFileRef?: WorkspaceFileRef;
  filePath: string;
  fileName: string;
  ext: string;
}): string | null {
  if (!isHtmlPreviewExt(file.ext)) return null;
  if (file.attachmentFileRef) {
    return localHtmlBrowserUrl(
      { kind: 'attachment', ref: file.attachmentFileRef },
      file.fileName,
    );
  }
  if (file.workspaceFileRef) {
    return localHtmlBrowserUrl(
      { kind: 'workspace', ref: file.workspaceFileRef },
      file.fileName,
    );
  }
  return absolutePathToFileUrl(file.filePath);
}

