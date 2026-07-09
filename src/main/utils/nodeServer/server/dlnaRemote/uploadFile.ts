import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { DLNARemoteUploadRecordStore } from '../../store/dlnaRemote/uploadRecord';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { buildDLNARemoteStoredName, buildDLNARemoteUploadRecord, ensureDLNARemoteUploadRootDir, getDLNARemoteUploadMaxFileSizeMB, toDLNARemoteUploadRecordClient } from './uploadUtils';

export type UploadDLNARemoteFileRequest = {
  accessToken: string;
};

export type UploadDLNARemoteFileResponse = {
  record: ReturnType<typeof toDLNARemoteUploadRecordClient>;
};

type UploadDLNARemoteFileProps = LogicFuncProps<UploadDLNARemoteFileRequest, UploadDLNARemoteFileResponse>;

const uploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, ensureDLNARemoteUploadRootDir());
    },
    filename: (_req, file, cb) => {
      cb(null, buildDLNARemoteStoredName(file.originalname));
    },
  }),
  limits: {
    fileSize: 1024 * 1024 * getDLNARemoteUploadMaxFileSizeMB(),
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (path.basename(file.originalname).startsWith('.')) {
      cb(new Error('HIDDEN_FILES_FORBIDDEN'));
      return;
    }
    cb(null, true);
  },
});

export default async function ({ requestBody, responseBody }: UploadDLNARemoteFileProps): Promise<UploadDLNARemoteFileResponse> {
  const accessToken = requestBody.headers['x-dlna-remote-token'];
  requireDLNARemoteAccessToken(Array.isArray(accessToken) ? accessToken[0] : accessToken);

  return await new Promise<UploadDLNARemoteFileResponse>((resolve, reject) => {
    uploadMiddleware.single('file')(requestBody, responseBody, (error) => {
      if (error) {
        const uploadedFile = requestBody.file as Express.Multer.File | undefined;
        if (uploadedFile?.path && fs.existsSync(uploadedFile.path)) {
          fs.unlinkSync(uploadedFile.path);
        }
        reject(error);
        return;
      }

      const file = requestBody.file as Express.Multer.File | undefined;
      if (!file) {
        reject(new Error('UPLOAD_FILE_REQUIRED'));
        return;
      }

      const record = buildDLNARemoteUploadRecord({
        id: DLNARemoteUploadRecordStore.getId(),
        originalName: file.originalname,
        storedName: file.filename,
        absolutePath: file.path,
        size: file.size,
        mimeType: file.mimetype,
      });

      DLNARemoteUploadRecordStore.add(record);
      resolve({ record: toDLNARemoteUploadRecordClient(record) });
    });
  });
}
