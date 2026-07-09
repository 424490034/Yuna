import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { castMediaToDLNA } from '../../../dlna';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { getDLNARemoteServerBaseUrl } from './uploadUtils';
import { buildSharedFileDownloadPath, resolveSafeSharedPath } from './sharedFilePath';

/** 共享文件投屏请求参数 */
export type SharedFileCastRequest = {
  /** 访问令牌 */
  accessToken: string;
  /** 共享文件夹 ID */
  shareFolderId: number;
  /** 相对于共享根目录的文件路径 */
  path: string;
  /** 目标 DLNA 设备的 location URL */
  deviceLocation: string;
};

/** 共享文件投屏响应 */
export type SharedFileCastResponse = {
  /** 是否成功 */
  success: boolean;
  /** 结果消息 */
  message: string;
};

/** 共享文件投屏逻辑类型 */
type SharedFileCastProps = LogicFuncProps<SharedFileCastRequest, SharedFileCastResponse>;

/** 将共享文件投屏到 DLNA 设备 */
export default async function ({ requestBody: { body } }: SharedFileCastProps): Promise<SharedFileCastResponse> {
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

  // info 安全校验：确保解析后的真实路径在 sharePath 内
  const safeFile = resolveSafeSharedPath(targetFolder.sharePath, body.path);
  const fileStat = fs.statSync(safeFile.targetPath);
  if (!fileStat.isFile()) {
    throw new Error('PATH_NOT_FILE');
  }

  // info 构建媒体文件的完整下载 URL
  const serverBaseUrl = getDLNARemoteServerBaseUrl();
  const mediaUrl = `${serverBaseUrl}${buildSharedFileDownloadPath(targetFolder.id, safeFile.relativePath)}`;

  // info 获取文件名作为媒体标题
  const mediaTitle = path.basename(safeFile.targetPath);

  // info 执行 DLNA 投屏
  const result = await castMediaToDLNA({
    deviceLocation: body.deviceLocation,
    mediaUrl,
    mediaTitle,
  });

  return {
    success: true,
    message: result?.message || '投屏成功',
  };
}
