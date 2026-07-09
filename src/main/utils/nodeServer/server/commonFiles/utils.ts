import fs from 'fs';
import path from 'path';
import { getSystemPaths } from '../../../systemFolder';
import { SystemPathKeys } from '../../types/computer/systemPaths';
import { CommonFileItem, CommonMediaKind } from './types';

// info 图片文件后缀集合
const imageExts = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.ico', '.avif']);

// info 视频文件后缀集合
const videoExts = new Set(['.mp4', '.mov', '.avi', '.mkv', '.wmv', '.flv', '.webm', '.m4v']);

// info 音乐文件后缀集合
const audioExts = new Set(['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.wma']);

// info 文档文件后缀集合
const documentExts = new Set(['.txt', '.md', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.pdf', '.json', '.ts', '.tsx', '.js', '.jsx', '.css', '.html']);

// info 资源管理器默认隐藏的系统文件名集合
const explorerHiddenNames = new Set(['desktop.ini', 'thumbs.db']);

// info 允许越权校验的常用目录根类型清单
const allowedRootTypes: SystemPathKeys[] = [
  SystemPathKeys.Desktop,
  SystemPathKeys.Downloads,
  SystemPathKeys.Documents,
  SystemPathKeys.Pictures,
  SystemPathKeys.Music,
  SystemPathKeys.Videos,
];

// info 判断是否需要在常用文件中展示
export const shouldShowCommonFileItem = (name: string): boolean => {
  const lowerName = name.toLowerCase();

  if (lowerName.endsWith('.lnk')) return false;
  if (explorerHiddenNames.has(lowerName)) return false;

  return true;
};

// info 规范化本地路径
export const normalizeLocalPath = (filePath: string): string => {
  return path.normalize(filePath.replaceAll('/', path.sep));
};

// info 校验常用文件目录路径
export const assertCommonFilesDirectory = (targetPath: string): string => {
  const normalizedTargetPath = normalizeLocalPath(targetPath);

  if (!fs.existsSync(normalizedTargetPath)) throw '目标目录不存在';
  if (!fs.statSync(normalizedTargetPath).isDirectory()) throw '目标路径不是文件夹';

  return normalizedTargetPath;
};

// info 获取所有常用目录根的真实路径列表
export const getAllCommonRootPaths = (): string[] => {
  const rootPaths: string[] = [];
  const systemPaths = getSystemPaths();

  for (const rootType of allowedRootTypes) {
    const sysPath = systemPaths.find((item) => item.value === rootType)?.path;
    if (sysPath) rootPaths.push(normalizeLocalPath(sysPath));
  }

  return rootPaths;
};

// info 校验目标路径必须严格位于某个常用目录根之下（或等于根目录）
// info 防止路径遍历攻击导致越权访问系统敏感文件
export const assertWithinCommonRoot = (targetPath: string): string => {
  const normalizedTarget = normalizeLocalPath(targetPath);
  const resolvedTarget = path.resolve(normalizedTarget);
  const allowedRoots = getAllCommonRootPaths();

  for (const root of allowedRoots) {
    const resolvedRoot = path.resolve(root);

    // info 路径必须等于根目录或在根目录之下（按路径分隔符严格匹配，避免前缀欺骗）
    if (
      resolvedTarget === resolvedRoot ||
      resolvedTarget.startsWith(resolvedRoot + path.sep)
    ) {
      return resolvedTarget;
    }
  }

  throw '路径越权访问';
};

// info 判断路径是否为常用目录根本身
export const isCommonRootPath = (targetPath: string): boolean => {
  const resolvedTarget = path.resolve(targetPath);

  return getAllCommonRootPaths().some(
    (root) => path.resolve(root) === resolvedTarget,
  );
};

// info 获取常用目录真实路径
export const getCommonRootPath = (rootType: SystemPathKeys): string => {
  const rootPath = getSystemPaths().find((item) => item.value === rootType)?.path;

  if (!rootPath) throw '常用目录不存在';

  return normalizeLocalPath(rootPath);
};

// info 判断文件媒体类型
export const getMediaKind = (ext: string): CommonMediaKind => {
  const lowerExt = ext.toLowerCase();

  if (imageExts.has(lowerExt)) return 'image';
  if (videoExts.has(lowerExt)) return 'video';
  if (audioExts.has(lowerExt)) return 'audio';
  if (documentExts.has(lowerExt)) return 'document';

  return 'other';
};

// info 获取文件扩展名（小写，含点号）
// info 提供此函数避免外部文件需要重复导入 path 模块（且避免与请求体 path 字段命名冲突）
export const getCommonFileExt = (filePath: string): string => {
  return path.extname(filePath).toLowerCase();
};

// info 获取文件展示图标
export const getCommonFileIcon = (params: {
  kind: 'file' | 'folder';
  mediaKind: CommonMediaKind;
}): string => {
  if (params.kind === 'folder') return 'win/folder';
  if (params.mediaKind === 'document') return 'win/docs-sm';
  if (params.mediaKind === 'audio') return 'win/1585';
  if (params.mediaKind === 'image') return 'win/pics-sm';
  if (params.mediaKind === 'video') return 'win/1593';

  return 'win/docs-sm';
};

// info 构造常用文件项
export const createCommonFileItem = (params: {
  filePath: string;
  dirent: fs.Dirent;
}): CommonFileItem => {
  const stat = fs.statSync(params.filePath);
  const ext = params.dirent.isFile() ? path.extname(params.dirent.name) : '';
  const kind = params.dirent.isDirectory() ? 'folder' : 'file';
  const mediaKind = kind === 'file' ? getMediaKind(ext) : 'other';
  const previewPath = mediaKind === 'image' ? params.filePath : undefined;

  return {
    id: params.filePath,
    name: params.dirent.name,
    path: params.filePath,
    kind,
    mediaKind,
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    iconPath: getCommonFileIcon({ kind, mediaKind }),
    previewPath,
    ext: ext || undefined,
  };
};

// info 生成不覆盖已有文件的目标路径
export const getAvailableTargetPath = (targetPath: string): string => {
  if (!fs.existsSync(targetPath)) return targetPath;

  const dirName = path.dirname(targetPath);
  const extName = path.extname(targetPath);
  const baseName = path.basename(targetPath, extName);
  let index = 1;
  let nextPath = path.join(dirName, `${baseName} (${index})${extName}`);

  while (fs.existsSync(nextPath)) {
    index += 1;
    nextPath = path.join(dirName, `${baseName} (${index})${extName}`);
  }

  return nextPath;
};

// info 复制常用文件来源到目标目录
export const copyCommonFileSourcesToTargetDirectory = (params: {
  sourcePaths: string[];
  targetPath: string;
}): string[] => {
  const normalizedTargetPath = assertCommonFilesDirectory(params.targetPath);

  return params.sourcePaths.flatMap((sourcePath) => {
    const normalizedSourcePath = normalizeLocalPath(sourcePath);

    if (!fs.existsSync(normalizedSourcePath)) throw '源文件不存在';

    const targetFilePath = getAvailableTargetPath(
      path.join(normalizedTargetPath, path.basename(normalizedSourcePath)),
    );

    if (normalizedSourcePath === targetFilePath) return [];

    fs.cpSync(normalizedSourcePath, targetFilePath, { recursive: true });

    return [targetFilePath];
  });
};
