import { DLNAUploadConfigStore } from '../../../store/dlna/uploadConfig';
import { DLNAUploadConfigType } from '../../../types';

export type DLNAUploadConfigQueryResponse = DLNAUploadConfigType;

export default async function (): Promise<DLNAUploadConfigQueryResponse> {
  return DLNAUploadConfigStore.query();
}
