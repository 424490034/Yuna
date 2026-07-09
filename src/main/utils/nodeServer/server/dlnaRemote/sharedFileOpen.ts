import fs from 'fs';
import { shell } from 'electron';
import { LogicFuncProps } from '../../router';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { resolveSafeSharedPath } from './sharedFilePath';

/** 共享文件系统打开请求参数 */
export type SharedFileOpenRequest = {
  /** 访问令牌 */
  accessToken: string;
  /** 共享文件夹 ID */
  shareFolderId: number;
  /** 相对于共享根目录的文件路径 */
  path: string;
};

/** 共享文件系统打开响应 */
export type SharedFileOpenResponse = {
  /** 是否成功 */
  success: boolean;
  /** 结果消息 */
  message: string;
};

/** 共享文件系统打开逻辑类型 */
type SharedFileOpenProps = LogicFuncProps<SharedFileOpenRequest, SharedFileOpenResponse>;

/** 在桌面端系统打开共享文件 */
export default async function ({ requestBody: { body } }: SharedFileOpenProps): Promise<SharedFileOpenResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  // info 校验是否允许系统打开
  const config = DLNARemoteConnectionCodeStore.query();
  if (!config.allowSystemOpen) {
    throw new Error('SYSTEM_OPEN_DISABLED');
  }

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

  // info 使用系统默认程序打开文件
  const openError = await shell.openPath(safeFile.targetPath);
  if (openError) {
    throw new Error(openError);
  }

  return {
    success: true,
    message: '已打开文件',
  };
}
