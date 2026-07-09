import fs from 'fs';
import type { Dirent } from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { getMediaKind } from '../../server/commonFiles/utils';
import { CommonMediaKind } from '../../server/commonFiles/types';
import { getDLNARemoteServerBaseUrl } from './uploadUtils';
import { buildSharedFileDownloadPath, resolveSafeSharedEntryPath, resolveSafeSharedPath } from './sharedFilePath';

/** 共享文件构建参数 */
type BuildSharedFileParams = {
  entry: Dirent;
  shareRootPath: string;
  parentPath: string;
  folderId: number;
  serverBaseUrl: string;
};

/** 共享文件媒体类型 */
export type SharedFileMediaKind = CommonMediaKind;

/** 共享文件项 */
export type SharedFileItem = {
  /** 文件/目录名称 */
  name: string;
  /** 相对于共享根目录的路径 */
  path: string;
  /** 是否为目录 */
  isDirectory: boolean;
  /** 文件大小（字节），目录为 0 */
  size: number;
  /** 修改时间戳（毫秒） */
  modifiedTime: number;
  /** 媒体类型 */
  mediaKind: SharedFileMediaKind;
  /** 相对下载路径（用于静态资源访问） */
  downloadUrl: string;
};

/** 共享文件列表请求参数 */
export type SharedFileListRequest = {
  /** 访问令牌 */
  accessToken: string;
  /** 共享文件夹 ID */
  shareFolderId: number;
  /** 子路径（相对于共享根目录），为空表示根目录 */
  subPath?: string;
  /** 搜索关键词，存在时递归搜索当前目录及子目录 */
  keyword?: string;
};

/** 共享文件列表响应 */
export type SharedFileListResponse = {
  /** 文件列表 */
  files: SharedFileItem[];
  /** 当前浏览的相对路径 */
  currentPath: string;
};

/** 共享文件列表逻辑类型 */
type SharedFileListProps = LogicFuncProps<SharedFileListRequest, SharedFileListResponse>;

/** 构建共享文件项 */
const buildSharedFileItem = ({
  entry,
  shareRootPath,
  parentPath,
  folderId,
  serverBaseUrl,
}: BuildSharedFileParams): SharedFileItem => {
  const safeEntry = resolveSafeSharedEntryPath(shareRootPath, parentPath, entry.name);
  const ext = path.extname(entry.name);
  const stat = fs.statSync(safeEntry.targetPath);
  const isDirectory = stat.isDirectory();
  const mediaKind: SharedFileMediaKind = isDirectory ? 'other' : getMediaKind(ext);
  const downloadUrl = `${serverBaseUrl}${buildSharedFileDownloadPath(folderId, safeEntry.relativePath)}`;

  return {
    name: entry.name,
    path: safeEntry.relativePath,
    isDirectory,
    size: isDirectory ? 0 : stat.size,
    modifiedTime: stat.mtimeMs,
    mediaKind,
    downloadUrl,
  };
};

/** 按目录优先和名称排序文件列表 */
const sortSharedFiles = (files: SharedFileItem[]) => files.sort((a, b) => {
  if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
  return a.name.localeCompare(b.name);
});

/** 递归搜索共享文件 */
const searchSharedFiles = (params: {
  shareRootPath: string;
  targetPath: string;
  folderId: number;
  serverBaseUrl: string;
  keyword: string;
  visitedPaths?: Set<string>;
}): SharedFileItem[] => {
  const { shareRootPath, targetPath, folderId, serverBaseUrl, keyword } = params;
  const visitedPathSet = params.visitedPaths ?? new Set<string>();
  if (visitedPathSet.has(targetPath)) {
    return [];
  }

  visitedPathSet.add(targetPath);
  const normalizedKeyword = keyword.toLowerCase();
  const entries = fs.readdirSync(targetPath, { withFileTypes: true });
  const files: SharedFileItem[] = [];

  entries
    .filter((entry) => !entry.name.startsWith('.'))
    .forEach((entry) => {
      try {
        const file = buildSharedFileItem({ entry, shareRootPath, parentPath: targetPath, folderId, serverBaseUrl });
        if (file.name.toLowerCase().includes(normalizedKeyword) || file.path.toLowerCase().includes(normalizedKeyword)) {
          files.push(file);
        }

        if (file.isDirectory) {
          files.push(...searchSharedFiles({
            shareRootPath,
            targetPath: file.path ? path.resolve(shareRootPath, file.path) : shareRootPath,
            folderId,
            serverBaseUrl,
            keyword,
            visitedPaths: visitedPathSet,
          }));
        }
      } catch (error) {
        if (!(error instanceof Error && error.message === 'INVALID_PATH')) {
          throw error;
        }
      }
    });

  return files;
};

/** 获取共享文件夹内的文件/子目录列表 */
export default async function ({ requestBody: { body } }: SharedFileListProps): Promise<SharedFileListResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  // info 查询指定共享文件夹详情
  const targetFolder = await ShareFolderStore.detail({ id: body.shareFolderId });
  if (!targetFolder) {
    throw new Error('SHARED_FOLDER_NOT_FOUND');
  }

  // info 校验共享文件夹是否处于运行状态
  if (targetFolder.status !== TaskStatusKeys.Open) {
    throw new Error('SHARED_FOLDER_NOT_RUNNING');
  }

  // info 构建并校验目标真实路径
  const safeTarget = resolveSafeSharedPath(targetFolder.sharePath, body.subPath);

  // info 校验目标路径是否为目录
  const targetStat = fs.statSync(safeTarget.targetPath);
  if (!targetStat.isDirectory()) {
    throw new Error('PATH_NOT_DIRECTORY');
  }

  const serverBaseUrl = getDLNARemoteServerBaseUrl();
  const keyword = body.keyword?.trim();
  const files = keyword
    ? sortSharedFiles(searchSharedFiles({
      shareRootPath: safeTarget.shareRootPath,
      targetPath: safeTarget.targetPath,
      folderId: targetFolder.id,
      serverBaseUrl,
      keyword,
    }))
    : sortSharedFiles(fs.readdirSync(safeTarget.targetPath, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.'))
      .flatMap((entry) => {
        try {
          return [buildSharedFileItem({
            entry,
            shareRootPath: safeTarget.shareRootPath,
            parentPath: safeTarget.targetPath,
            folderId: targetFolder.id,
            serverBaseUrl,
          })];
        } catch (error) {
          if (error instanceof Error && error.message === 'INVALID_PATH') {
            return [];
          }

          throw error;
        }
      }));

  return {
    files,
    currentPath: safeTarget.relativePath,
  };
}
