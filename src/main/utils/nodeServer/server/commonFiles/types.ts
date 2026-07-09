import { SystemPathKeys } from '../../types/computer/systemPaths';

// info 常用文件根目录类型
export type CommonFilesRootType = SystemPathKeys;

// info 常用文件类型
export type CommonFileKind = 'file' | 'folder';

// info 常用媒体类型
export type CommonMediaKind = 'image' | 'video' | 'audio' | 'document' | 'other';

// info 常用文件项结构
export type CommonFileItem = {
  id: string;
  name: string;
  path: string;
  kind: CommonFileKind;
  mediaKind: CommonMediaKind;
  size?: number;
  modifiedAt?: string;
  iconPath: string;
  previewPath?: string;
  ext?: string;
};

// info 根路径请求参数
export type CommonFilesRootPathRequest = {
  rootType: CommonFilesRootType;
};

// info 根路径响应参数
export type CommonFilesRootPathResponse = {
  rootType: CommonFilesRootType;
  path: string;
};

// info 文件列表请求参数
export type CommonFilesListRequest = {
  path: string;
};

// info 文件列表响应参数
export type CommonFilesListResponse = {
  currentPath: string;
  parentPath?: string;
  items: CommonFileItem[];
};

// info 文件打开请求参数
export type CommonFileOpenRequest = {
  path: string;
  mediaKind: CommonMediaKind;
  openMode: 'system' | 'preview';
};

// info 通用执行结果
export type CommonFileActionResponse = {
  success: boolean;
};

// info 文件删除请求参数
export type CommonFileDeleteRequest = {
  path: string;
};

// info 文件下载请求参数（GET query）
export type CommonFileDownloadRequest = {
  // info 文件路径
  path: string;
};

// info 文件上传响应参数
export type CommonFileUploadResponse = {
  // info 是否成功
  success: boolean;
  // info 已保存的文件路径列表
  savedPaths: string[];
  // info 跳过的文件名（如不安全的文件名）
  skippedFiles: string[];
};

// info 拖拽落盘请求参数
export type CommonFileDropRequest = {
  sourcePaths: string[];
  targetPath: string;
  targetKind: 'desktop' | 'folder';
};

// info 剪贴板粘贴类型
export type CommonFilesPasteKind = 'files' | 'image' | 'empty';

// info 剪贴板粘贴请求参数
export type CommonFilesPasteClipboardRequest = {
  rootType: CommonFilesRootType;
  targetPath: string;
};

// info 剪贴板粘贴响应参数
export type CommonFilesPasteClipboardResponse = CommonFileActionResponse & {
  pastedCount: number;
  pastedKind: CommonFilesPasteKind;
  targetPaths: string[];
};
