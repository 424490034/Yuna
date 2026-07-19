/**
 * 从文件路径构建预览目标
 * 组合 MIME 类型判定、文件分类和文件名提取
 */
import { getMimeTypeForExt, classifyFileExt, extnameOf, basenameOf } from '../../lib/generated-files';
import type { FilePreviewTarget } from './types';

/* 根据文件路径构建 FilePreviewTarget 对象 */
export function buildPreviewTarget(filePath: string): FilePreviewTarget {
  const fileName = basenameOf(filePath);
  const ext = extnameOf(filePath);
  return {
    filePath,
    fileName,
    ext,
    mimeType: getMimeTypeForExt(ext),
    contentType: classifyFileExt(ext),
  };
}

/** 从 WorkspaceRoot + relative path 构建 FilePreviewTarget */
export function buildWorkspacePreviewTarget(input: {
  workspaceRoot: string;
  relativePath: string;
}): FilePreviewTarget {
  const filePath = `${input.workspaceRoot}/${input.relativePath}`;
  return buildPreviewTarget(filePath);
}

/** 从 AttachmentRenderPart 构建 FilePreviewTarget */
export function buildAttachmentPreviewTarget(part: {
  reference: { uri: string; name: string };
}): FilePreviewTarget {
  return buildPreviewTarget(part.reference.uri);
}
