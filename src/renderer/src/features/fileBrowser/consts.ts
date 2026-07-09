/**
 * 文件共享浏览器 — 常量定义
 */
import { CategoryKey } from './types';

/**
 * 侧边栏分类配置
 */
export const CATEGORY_CONFIG: Array<{
  key: CategoryKey;
  label: string;
}> = [
  { key: 'all', label: '全部文件' },
  { key: 'directory', label: '文件夹' },
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'audio', label: '音频' },
  { key: 'other', label: '其它' },
];

/**
 * 分类到 FileItem.type 的映射（all 表示全部）
 */
export const CATEGORY_TYPE_MAP: Record<CategoryKey, string[]> = {
  all: ['directory', 'image', 'video', 'audio', 'other'],
  directory: ['directory'],
  image: ['image'],
  video: ['video'],
  audio: ['audio'],
  other: ['other'],
};

/**
 * 视频格式到 MIME 类型的映射
 */
export const VIDEO_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogg: 'video/ogg',
  avi: 'video/x-msvideo',
  mov: 'video/quicktime',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  mkv: 'video/x-matroska',
  m4v: 'video/x-m4v',
  '3gp': 'video/3gpp',
};
