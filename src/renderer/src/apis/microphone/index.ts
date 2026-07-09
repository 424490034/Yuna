import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

export interface MicStatus {
  volume: number;
  isMute: boolean;
}

export const useMicrophoneQuery = (manual: boolean = true) =>
  useRequest<MicStatus>(
    {
      url: NodeIPCServerUrl.SystemMicrophoneQuery,
      method: 'post',
    },
    {
      manual,
    },
  );

export const useMicrophoneUpdate = () =>
  useRequest<string, { volume?: number; isMute?: boolean }>(
    {
      url: NodeIPCServerUrl.SystemMicrophoneUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );
