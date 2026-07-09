import { LogicFuncProps } from '../../router';
import { DLNARemoteUploadRecordStore } from '../../store/dlnaRemote/uploadRecord';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ensureDLNARemoteUploadRecordMediaUrl, toDLNARemoteUploadRecordClient } from './uploadUtils';

export type QueryDLNARemoteUploadsRequest = {
  accessToken: string;
};

export type QueryDLNARemoteUploadsResponse = {
  records: ReturnType<typeof toDLNARemoteUploadRecordClient>[];
};

type QueryDLNARemoteUploadsProps = LogicFuncProps<QueryDLNARemoteUploadsRequest, QueryDLNARemoteUploadsResponse>;

export default async function ({ requestBody: { body } }: QueryDLNARemoteUploadsProps): Promise<QueryDLNARemoteUploadsResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  return {
    records: DLNARemoteUploadRecordStore.query()
      .map((record) => ensureDLNARemoteUploadRecordMediaUrl(record))
      .map((record) => toDLNARemoteUploadRecordClient(record)),
  };
}
