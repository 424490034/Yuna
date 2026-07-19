/**
 * 文件预览系统共享类型定义
 */
import type { FileContentType, GeneratedFileBaseline } from '../../lib/generated-files';

/* 文件预览目标 */
export interface FilePreviewTarget {
  filePath: string;
  fileName: string;
  ext: string;
  mimeType: string;
  contentType: FileContentType;
  size?: number;
  action?: 'created' | 'modified';
  fullContent?: string;
  baseline?: GeneratedFileBaseline;
  edits?: Array<{ old: string; new: string }>;
}
