import { LogicFuncProps } from '../../router';
import { exchangeDLNARemoteConnectionCode } from './sessionManager';

export type ExchangeDLNARemoteSessionRequest = {
  connectionCode: string;
};

export type ExchangeDLNARemoteSessionResponse = {
  accessToken: string;
  expiresAt: number;
  renewCount: number;
  canRenew: boolean;
  selectedDeviceLocation?: string;
};

type ExchangeDLNARemoteSessionProps = LogicFuncProps<
  ExchangeDLNARemoteSessionRequest,
  ExchangeDLNARemoteSessionResponse
>;

export default async function ({
  requestBody: { body },
}: ExchangeDLNARemoteSessionProps): Promise<ExchangeDLNARemoteSessionResponse> {
  return exchangeDLNARemoteConnectionCode(body?.connectionCode);
}
