/**
 * 文件共享浏览器 — 类型定义
 */

/**
 * 面包屑导航项
 */
export interface BreadcrumbItem {
  /** 显示名称 */
  name: string;
  /** 点击跳转的 baseUrl 路径 */
  href: string;
}

/**
 * 文件/文件夹项
 */
export interface FileItem {
  /** 文件/文件夹名称 */
  name: string;
  /** 类型: directory / image / video / audio / other */
  type: 'directory' | 'image' | 'video' | 'audio' | 'other';
  /** 文件大小（字节，目录为 0） */
  size: number;
  /** 文件扩展名（含点号，如 .mp4） */
  extension: string;
  /** 修改时间 ISO 字符串 */
  modifiedAt: string;
  /** 访问 URL（相对路径） */
  href: string;
  /** 缩略图 URL（仅图片类型，用于表格内小图展示） */
  thumbnailUrl?: string;
}

/**
 * 文件列表 API 响应
 */
export interface FileListResponse {
  /** 面包屑导航 */
  breadcrumbs: BreadcrumbItem[];
  /** 文件夹列表 */
  directories: FileItem[];
  /** 媒体文件列表（图片 + 视频 + 音频） */
  mediaFiles: FileItem[];
  /** 普通文件列表 */
  regularFiles: FileItem[];
  /** 是否启用上传功能 */
  uploadEnabled: boolean;
  /** 是否启用剪贴板功能 */
  clipboardEnabled: boolean;
  /** 上传接口路径 */
  uploadRoutePath?: string;
}

/**
 * 文件列表 API 请求体
 */
export interface FileListRequest {
  /** URL 路径（如 /share/folder/videos） */
  baseUrl: string;
}

/**
 * 侧边栏分类键
 */
export type CategoryKey = 'all' | 'directory' | 'image' | 'video' | 'audio' | 'other';

/**
 * 运行中的共享文件夹项（用于快捷切换下拉框）
 */
export interface SharedFolderItem {
  /** 共享文件夹 ID */
  id: number;
  /** 共享文件夹名称 */
  name: string;
  /** 路由前缀（即文件浏览器的 baseUrl） */
  routePrefix: string;
}
