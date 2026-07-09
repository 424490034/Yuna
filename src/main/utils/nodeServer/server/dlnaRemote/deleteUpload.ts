import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { DLNARemoteUploadRecordStore } from '../../store/dlnaRemote/uploadRecord';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ensureDLNARemoteUploadRootDir, isPathInsideDLNARemoteUploadRoot } from './uploadUtils';

export type DeleteDLNARemoteUploadRequest = {
  accessToken: string;
  recordId: string;
};

export type DeleteDLNARemoteUploadResponse = {
  success: boolean;
};

type DeleteDLNARemoteUploadProps = LogicFuncProps<DeleteDLNARemoteUploadRequest, DeleteDLNARemoteUploadResponse>;

export default async function ({ requestBody: { body } }: DeleteDLNARemoteUploadProps): Promise<DeleteDLNARemoteUploadResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  const record = DLNARemoteUploadRecordStore.detail(body.recordId);
  if (!record) {
    throw new Error('UPLOAD_RECORD_NOT_FOUND');
  }

  const uploadRootDir = ensureDLNARemoteUploadRootDir();
  const absolutePath = path.resolve(record.absolutePath);
  const rootPath = path.resolve(uploadRootDir);

  if (!isPathInsideDLNARemoteUploadRoot(absolutePath, rootPath)) {
    throw new Error('DELETE_PATH_FORBIDDEN');
  }

  try {
    if (fs.existsSync(absolutePath)) {
      fs.unlinkSync(absolutePath);
    }
  } catch (error) {
    throw error instanceof Error ? error : new Error('DELETE_FAILED');
  }

  DLNARemoteUploadRecordStore.delete(body.recordId);

  return { success: true };
}
