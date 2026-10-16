/**
 * 文件共享浏览器 — 文件元信息工具
 * 提供大小/日期格式化与文件类型图标、标签映射，供表格与卡片列表复用
 */
import React from 'react';
import {
  FolderFilled,
  FileImageFilled,
  PlayCircleFilled,
  SoundFilled,
  FileTextFilled,
} from '@ant-design/icons';
import { FileItem } from '../types';

/**
 * 格式化文件大小为易读字符串
 * @param bytes 文件字节数
 * @returns 格式化后的大小文本
 */
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '-';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const size = bytes / Math.pow(k, i);

  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

/**
 * 格式化日期为简短显示
 * @param isoString ISO 时间字符串
 * @returns YYYY-MM-DD 文本
 */
export const formatDate = (isoString: string): string => {
  const d = new Date(isoString);

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 文件类型对应的彩色图标 */
export const FILE_TYPE_ICON: Record<string, React.ReactNode> = {
  directory: <FolderFilled style={{ color: '#f5c53f', fontSize: 18 }} />,
  image: <FileImageFilled style={{ color: '#4CAF50', fontSize: 18 }} />,
  video: <PlayCircleFilled style={{ color: '#F44336', fontSize: 18 }} />,
  audio: <SoundFilled style={{ color: '#2196F3', fontSize: 18 }} />,
};

/** 默认文件图标 */
export const DEFAULT_FILE_ICON = (
  <FileTextFilled style={{ color: '#9E9E9E', fontSize: 18 }} />
);

/** 文件类型中文标签 */
export const FILE_TYPE_LABEL: Record<string, string> = {
  directory: '目录',
  image: '图片',
  video: '视频',
  audio: '音频',
  other: '其它',
};

/**
 * 按文件名关键词过滤文件列表
 * @param files 文件列表
 * @param searchValue 搜索关键词
 * @returns 过滤后的文件列表
 */
export const filterByName = (
  files: FileItem[],
  searchValue: string,
): FileItem[] => {
  const keyword = searchValue.trim().toLowerCase();

  if (!keyword) return files;

  return files.filter((file) => file.name.toLowerCase().includes(keyword));
};
