import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { DLNARemoteUploadRecordStore } from '../../store/dlnaRemote/uploadRecord';
import { castMediaToDLNA } from '../../../dlna';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ensureDLNARemoteUploadRootDir, buildDLNARemoteMediaAbsoluteUrl, ensureDLNARemoteUploadRecordMediaUrl, isPathInsideDLNARemoteUploadRoot } from './uploadUtils';

export type CastDLNARemoteUploadRequest = {
  accessToken: string;
  recordId: string;
  deviceLocation: string;
};

export type CastDLNARemoteUploadResponse = {
  success: boolean;
  message: string;
};

type CastDLNARemoteUploadProps = LogicFuncProps<CastDLNARemoteUploadRequest, CastDLNARemoteUploadResponse>;

export default async function ({ requestBody: { body } }: CastDLNARemoteUploadProps): Promise<CastDLNARemoteUploadResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  const record = DLNARemoteUploadRecordStore.detail(body.recordId);
  if (!record) {
    throw new Error('UPLOAD_RECORD_NOT_FOUND');
  }

  const uploadRootDir = ensureDLNARemoteUploadRootDir();
  const absolutePath = path.resolve(record.absolutePath);
  if (!isPathInsideDLNARemoteUploadRoot(absolutePath, uploadRootDir)) {
    throw new Error('DELETE_PATH_FORBIDDEN');
  }

  if (!fs.existsSync(absolutePath)) {
    throw new Error('UPLOAD_FILE_MISSING');
  }

  const nextRecord = ensureDLNARemoteUploadRecordMediaUrl(record);
  const result = await castMediaToDLNA({
    deviceLocation: body.deviceLocation,
    mediaUrl: buildDLNARemoteMediaAbsoluteUrl(nextRecord.mediaUrl),
    mediaTitle: record.originalName,
  });

  DLNARemoteUploadRecordStore.update(record.id, {
    lastCastAt: Date.now(),
    mediaUrl: nextRecord.mediaUrl,
    mediaUrlExpiresAt: nextRecord.mediaUrlExpiresAt,
  });

  return {
    success: true,
    message: result?.message || '投屏成功',
  };
}
