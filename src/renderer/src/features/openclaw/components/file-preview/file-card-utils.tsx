/**
 * 文件卡片图标工具
 * 根据文件内容类型和 MIME 类型返回对应的图标元素
 */
import React from 'react';
import {
  FileTextOutlined,
  CodeOutlined,
  FileImageOutlined,
  PlayCircleOutlined,
  SoundOutlined,
  FileZipOutlined,
  FileOutlined,
} from '@ant-design/icons';
import type { FileContentType } from '../../lib/generated-files';

/* 图标尺寸常量 */
const ICON_SIZE = 16;

/* 根据文件类型返回对应的图标元素 */
export function getFileIcon(contentType: FileContentType, mimeType: string, _ext: string): React.ReactNode {
  if (contentType === 'code') return <CodeOutlined style={{ fontSize: ICON_SIZE }} />;
  if (contentType === 'video') return <PlayCircleOutlined style={{ fontSize: ICON_SIZE }} />;
  if (contentType === 'audio') return <SoundOutlined style={{ fontSize: ICON_SIZE }} />;
  if (mimeType.startsWith('image/')) return <FileImageOutlined style={{ fontSize: ICON_SIZE }} />;
  if (mimeType === 'application/zip' || mimeType === 'application/gzip') return <FileZipOutlined style={{ fontSize: ICON_SIZE }} />;
  if (contentType === 'document') return <FileTextOutlined style={{ fontSize: ICON_SIZE }} />;
  return <FileOutlined style={{ fontSize: ICON_SIZE }} />;
}
