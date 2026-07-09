/**
 * 文件预览系统共享类型定义
 */
import type { FileContentType } from '../../lib/generated-files';

/* 文件预览目标 */
export interface FilePreviewTarget {
  filePath: string;
  fileName: string;
  ext: string;
  mimeType: string;
  contentType: FileContentType;
  size?: number;
  action?: 'created' | 'edited';
  fullContent?: string;
  baseline?: string | null;
  edits?: Array<{ from: number; to: number; add: string; remove: string }>;
}
