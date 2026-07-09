import { LogicFuncProps } from '../../router';
import { renewDLNARemoteAccessToken } from './sessionManager';

export type RenewDLNARemoteSessionRequest = {
  accessToken: string;
};

export type RenewDLNARemoteSessionResponse = {
  valid: boolean;
  accessToken?: string;
  expiresAt?: number;
  renewCount?: number;
  canRenew?: boolean;
  selectedDeviceLocation?: string;
  errorCode?: string;
};

type RenewDLNARemoteSessionProps = LogicFuncProps<
  RenewDLNARemoteSessionRequest,
  RenewDLNARemoteSessionResponse
>;

/** 续期 DLNA 手机遥控器访问令牌 */
export default async function ({
  requestBody: { body },
}: RenewDLNARemoteSessionProps): Promise<RenewDLNARemoteSessionResponse> {
  const result = renewDLNARemoteAccessToken(body?.accessToken);

  if (!result.success) {
    return {
      valid: false,
      errorCode: result.code,
      canRenew: false,
    };
  }

  return {
    valid: true,
    accessToken: result.session.accessToken,
    expiresAt: result.session.expiresAt,
    renewCount: result.session.renewCount,
    canRenew: result.session.renewCount < 1,
    selectedDeviceLocation: result.session.selectedDeviceLocation,
  };
}
