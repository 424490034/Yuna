import fs from 'fs';
import path from 'path';
import { shell } from 'electron';
import { LogicFuncProps } from '../../router';
import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteUploadRecordStore } from '../../store/dlnaRemote/uploadRecord';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ensureDLNARemoteUploadRootDir, isPathInsideDLNARemoteUploadRoot } from './uploadUtils';

/** 系统打开上传文件请求参数 */
export type OpenDLNARemoteUploadFileRequest = {
  accessToken: string;
  recordId: string;
};

/** 系统打开上传文件响应 */
export type OpenDLNARemoteUploadFileResponse = {
  success: boolean;
  message: string;
};

/** 系统打开上传文件逻辑类型 */
type OpenDLNARemoteUploadFileProps = LogicFuncProps<OpenDLNARemoteUploadFileRequest, OpenDLNARemoteUploadFileResponse>;

/** 系统打开 DLNA 手机遥控器上传文件 */
export default async function ({ requestBody: { body } }: OpenDLNARemoteUploadFileProps): Promise<OpenDLNARemoteUploadFileResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  const config = DLNARemoteConnectionCodeStore.query();
  if (!config.allowSystemOpen) {
    throw new Error('SYSTEM_OPEN_DISABLED');
  }

  const record = DLNARemoteUploadRecordStore.detail(body.recordId);
  if (!record) {
    throw new Error('UPLOAD_RECORD_NOT_FOUND');
  }

  const uploadRootDir = ensureDLNARemoteUploadRootDir();
  const absolutePath = path.resolve(record.absolutePath);
  if (!isPathInsideDLNARemoteUploadRoot(absolutePath, uploadRootDir)) {
    throw new Error('OPEN_PATH_FORBIDDEN');
  }

  if (!fs.existsSync(absolutePath)) {
    throw new Error('UPLOAD_FILE_MISSING');
  }

  if (!fs.statSync(absolutePath).isFile()) {
    throw new Error('PATH_NOT_FILE');
  }

  const openError = await shell.openPath(absolutePath);
  if (openError) {
    throw new Error(openError);
  }

  return {
    success: true,
    message: '已打开文件',
  };
}
