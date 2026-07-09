import { LogicFuncProps } from '../../../router';
import {
  DLNAUploadConfigStore,
} from '../../../store/dlna/uploadConfig';
import {
  DLNAUploadConfigType,
  DefaultDLNAUploadConfig,
} from '../../../types';

export type DLNAUploadConfigEditRequest = Partial<DLNAUploadConfigType>;
export type DLNAUploadConfigEditResponse = DLNAUploadConfigType;

type DLNAUploadConfigEditProps = LogicFuncProps<
  DLNAUploadConfigEditRequest,
  DLNAUploadConfigEditResponse
>;

export default async function ({
  requestBody: { body },
}: DLNAUploadConfigEditProps): Promise<DLNAUploadConfigEditResponse> {
  return DLNAUploadConfigStore.update({
    ...DefaultDLNAUploadConfig,
    ...body,
  });
}
