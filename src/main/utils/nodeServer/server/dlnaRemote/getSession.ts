import { LogicFuncProps } from '../../router';
import { validateDLNARemoteAccessToken } from './sessionManager';

export type GetDLNARemoteSessionRequest = {
  accessToken: string;
};

export type GetDLNARemoteSessionResponse = {
  valid: boolean;
  expiresAt?: number;
  renewCount?: number;
  canRenew?: boolean;
  selectedDeviceLocation?: string;
  errorCode?: string;
};

type GetDLNARemoteSessionProps = LogicFuncProps<
  GetDLNARemoteSessionRequest,
  GetDLNARemoteSessionResponse
>;

export default async function ({
  requestBody: { body },
}: GetDLNARemoteSessionProps): Promise<GetDLNARemoteSessionResponse> {
  const result = validateDLNARemoteAccessToken(body?.accessToken);

  if (!result.valid) {
    return {
      valid: false,
      errorCode: result.code,
    };
  }

  return {
    valid: true,
    expiresAt: result.session.expiresAt,
    renewCount: result.session.renewCount,
    canRenew: result.session.renewCount < 1,
    selectedDeviceLocation: result.session.selectedDeviceLocation,
  };
}
