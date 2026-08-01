// info 文件拖拽上传 Hook — 移植自 cherry-studio
// info 处理文件拖拽、路径拖拽、文本拖拽，支持文件类型过滤与错误提示
import React, { useCallback, useState } from 'react';

// info Electron preload 文件 API 类型
interface FileApi {
  get: (path: string) => Promise<FileMetadata>;
  isDirectory: (path: string) => Promise<boolean>;
}

// info 获取 Electron preload 文件 API
function getFileApi(): FileApi {
  return (window as unknown as { api: { file: FileApi } }).api.file;
}

// info 本地类型：文件元数据
interface FileMetadata {
  id: string;
  name: string;
  origin_name: string;
  path: string;
  size: number;
  ext: string;
  type: FileType;
  created_at: string;
  count: number;
  tokens?: number;
  composerFileKind?: ComposerFileKind;
  fileTokenSourceId?: string;
}

// info 文件类型枚举
const FILE_TYPE = {
  IMAGE: 'image',
  VIDEO: 'video',
  AUDIO: 'audio',
  TEXT: 'text',
  DOCUMENT: 'document',
  OTHER: 'other',
} as const;

type FileType = (typeof FILE_TYPE)[keyof typeof FILE_TYPE];

// info Composer 文件来源类型
type ComposerFileKind = 'pasted-text';

// info Composer 附件描述符
interface ComposerAttachment {
  fileTokenSourceId: string;
  path?: string;
  name: string;
  origin_name: string;
  ext: string;
  size: number;
  type: FileType;
  composerFileKind?: ComposerFileKind;
}

// info file:// URL 字符串类型
type FileUrlString = `file://${string}`;

// info 生成唯一 fileTokenSourceId
function createComposerFileTokenSourceId(): string {
  return `file-token-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// info FileMetadata → ComposerAttachment 转换
function toComposerAttachment(meta: FileMetadata): ComposerAttachment {
  return {
    fileTokenSourceId: meta.fileTokenSourceId ?? createComposerFileTokenSourceId(),
    path: meta.path,
    name: meta.name,
    origin_name: meta.origin_name,
    ext: meta.ext,
    size: meta.size,
    type: meta.type,
    ...(meta.composerFileKind && { composerFileKind: meta.composerFileKind }),
  };
}

// info 批量转换 FileMetadata[] → ComposerAttachment[]
function toComposerAttachments(metas: readonly FileMetadata[]): ComposerAttachment[] {
  return metas.map(toComposerAttachment);
}

// info file:// URL → 本地路径
function fileUrlToPath(url: FileUrlString): string {
  const path = url.replace(/^file:\/\/\//, '').replace(/^file:\/\//, '');
  return decodeURIComponent(path);
}

// info 检查路径是否类似文件路径（用于 Composer 文件 token）
function isComposerFileTokenPathLike(path: string): boolean {
  return path.length > 0 && !path.startsWith('http://') && !path.startsWith('https://');
}

// info 获取文件扩展名
function getFileExtension(name: string): string {
  const dotIndex = name.lastIndexOf('.');
  return dotIndex !== -1 ? name.slice(dotIndex).toLowerCase() : '';
}

// info 检查文件是否被支持
function isSupportedFile(filePath: string, extensionSet: Set<string>): boolean {
  const ext = getFileExtension(filePath);
  return extensionSet.has(ext);
}

// info 过滤出支持的文件
function filterSupportedFiles(
  files: FileMetadata[],
  supportedExts: string[],
): FileMetadata[] {
  const extensionSet = new Set(supportedExts);
  return files.filter((file) => extensionSet.has(file.ext));
}

// info 从拖拽事件中获取文件列表
async function getFilesFromDropEvent(
  event: React.DragEvent<HTMLDivElement>,
): Promise<FileMetadata[]> {
  const items = event.dataTransfer?.items;
  if (!items) return [];

  const results: FileMetadata[] = [];
  for (const item of Array.from(items)) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) {
        const filePath = (file as File & { path?: string }).path ?? file.name;
        results.push({
          id: filePath,
          name: file.name,
          origin_name: file.name,
          path: filePath,
          size: file.size,
          ext: getFileExtension(file.name),
          type: FILE_TYPE.OTHER,
          created_at: new Date().toISOString(),
          count: 1,
        });
      }
    }
  }
  return results;
}

// info 从拖拽事件中获取文本
async function getTextFromDropEvent(
  event: React.DragEvent<HTMLDivElement>,
): Promise<string | null> {
  return event.dataTransfer?.getData('text/plain') ?? null;
}

// info 去掉包裹引号
function stripWrappingQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

// info 从拖拽文本中提取单个路径
function getSingleDroppedPathFromText(text: string): string | null {
  const lines = text
    .split(/\r\n?|\n/)
    .map((line) => stripWrappingQuotes(line.trim()))
    .filter(Boolean);

  if (lines.length !== 1) return null;

  const value = lines[0];
  let path = value;

  if (value.toLowerCase().startsWith('file://')) {
    try {
      path = fileUrlToPath(value as FileUrlString);
    } catch {
      path = value;
    }
  }

  return isComposerFileTokenPathLike(path) ? path : null;
}

// info 检查路径是文件还是目录
async function getDroppedPathKind(
  path: string,
): Promise<'file' | 'directory' | null> {
  try {
    const fileApi = getFileApi();
    return (await fileApi.isDirectory(path)) ? 'directory' : 'file';
  } catch {
    return null;
  }
}

// info 按类型拆分拖入的文件
async function splitDroppedFilesByKind(files: FileMetadata[]) {
  const items = await Promise.all(
    files.map(async (file) => ({
      file,
      kind: await getDroppedPathKind(file.path),
    })),
  );

  return {
    directories: items
      .filter((item) => item.kind === 'directory')
      .map((item) => item.file),
    files: items
      .filter((item) => item.kind !== 'directory')
      .map((item) => item.file),
  };
}

// info 内联 drag 状态管理 Hook
function useDrag<T extends HTMLElement>(
  onDrop?: (e: React.DragEvent<T>) => Promise<void> | void,
) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = useCallback((e: React.DragEvent<T>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent<T>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback(
    (e: React.DragEvent<T>) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.currentTarget.contains(e.relatedTarget as Node)) {
        return;
      }
      setIsDragging(false);
    },
    [],
  );

  const handleDrop = useCallback(
    async (e: React.DragEvent<T>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      await onDrop?.(e);
    },
    [onDrop],
  );

  return { isDragging, setIsDragging, handleDragOver, handleDragEnter, handleDragLeave, handleDrop };
}

// info 导出类型
export interface UseFileDragDropOptions {
  // info 支持的文件扩展名列表
  supportedExts: string[];
  // info 设置文件列表的回调
  setFiles: (updater: (prevFiles: ComposerAttachment[]) => ComposerAttachment[]) => void;
  // info 文本拖入回调
  onTextDropped?: (text: string) => void;
  // info 文件夹路径拖入回调
  onFolderPathDropped?: (path: string) => void;
  // info 是否启用拖拽
  enabled?: boolean;
}

export interface UseFileDragDropReturn {
  // info 是否正在拖拽中
  isDragging: boolean;
  // info 设置拖拽状态
  setIsDragging: React.Dispatch<React.SetStateAction<boolean>>;
  // info 拖拽悬停事件处理
  handleDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  // info 拖拽进入事件处理
  handleDragEnter?: (e: React.DragEvent<HTMLDivElement>) => void;
  // info 拖拽离开事件处理
  handleDragLeave?: (e: React.DragEvent<HTMLDivElement>) => void;
  // info 拖拽释放事件处理
  handleDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
}

// info Inputbar 文件拖拽上传 Hook
// info 处理文件拖拽、文本拖拽，支持文件类型过滤和错误提示
export function useFileDragDrop(options: UseFileDragDropOptions): UseFileDragDropReturn {
  const handleDrop = useCallback(
    async (event: React.DragEvent<HTMLDivElement>) => {
      if (!options.enabled) {
        return;
      }

      // info 处理文件拖拽
      const droppedFiles = await getFilesFromDropEvent(event).catch((err) => {
        console.error('useFileDragDrop handleDrop:', err);
        return null;
      });

      if (droppedFiles && droppedFiles.length > 0) {
        const { directories, files } = await splitDroppedFilesByKind(droppedFiles);
        directories.forEach((directory) => options.onFolderPathDropped?.(directory.path));

        const supportedFiles = await filterSupportedFiles(files, options.supportedExts);
        if (supportedFiles.length > 0) {
          options.setFiles((prevFiles) => [...prevFiles, ...toComposerAttachments(supportedFiles)]);
        }

        // info 有不支持的文件时打印提示
        if (files.length > 0 && supportedFiles.length !== files.length) {
          console.warn(
            `useFileDragDrop: ${files.length - supportedFiles.length} 个文件类型不支持`,
          );
        }
        return;
      }

      // info 处理文本拖入（路径拖入）
      const droppedText = await getTextFromDropEvent(event);
      if (!droppedText) return;

      const droppedPath = getSingleDroppedPathFromText(droppedText);
      if (droppedPath) {
        const pathKind = await getDroppedPathKind(droppedPath);
        if (pathKind === 'directory') {
          options.onFolderPathDropped?.(droppedPath);
          return;
        }

        if (pathKind === 'file') {
          try {
            const fileApi = getFileApi();
            const selectedFile = await fileApi.get(droppedPath);
            if (!selectedFile) {
              options.onTextDropped?.(droppedText);
              return;
            }

            const extensionSet = new Set(options.supportedExts);
            if (!isSupportedFile(droppedPath, extensionSet)) {
              console.warn('useFileDragDrop: 文件类型不支持');
              return;
            }

            options.setFiles((prevFiles) => [
              ...prevFiles,
              ...toComposerAttachments([selectedFile]),
            ]);
            return;
          } catch (error) {
            console.error('useFileDragDrop handleDrop path:', error);
            return;
          }
        }
      }

      // info 普通文本拖入
      options.onTextDropped?.(droppedText);
    },
    [options],
  );

  const dragState = useDrag(handleDrop);

  return {
    isDragging: options.enabled ? dragState.isDragging : false,
    setIsDragging: dragState.setIsDragging,
    handleDragOver: options.enabled ? dragState.handleDragOver : undefined,
    handleDragEnter: options.enabled ? dragState.handleDragEnter : undefined,
    handleDragLeave: options.enabled ? dragState.handleDragLeave : undefined,
    handleDrop: options.enabled ? dragState.handleDrop : undefined,
  };
}