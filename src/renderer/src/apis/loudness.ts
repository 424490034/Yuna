import { NodeIPCServerUrl } from '../consts/request';
import { useRequest } from '../hooks/useRequest';

export type QueryVolumeStatusProps = {
  volume: number;
  isMute: boolean;
};

// info 获取基础系统音量
export const useQueryVolumeStatus = (manual?: boolean) =>
  useRequest<QueryVolumeStatusProps>(
    {
      url: NodeIPCServerUrl.SystemVolumeBasics,
      method: 'post',
    },
    {
      manual,
    }
  );

type UpdateVolumeProps = {
  volume: number;
};

// info 更新系统音量
export const useUpdateVolume = () =>
  useRequest<void, UpdateVolumeProps>(
    {
      url: NodeIPCServerUrl.SystemVolumeUpdate,
      method: 'post',
    },
    {
      manual: true,
    }
  );

type MuteVolumeProps = {
  isMute: boolean;
};

// info 设置系统静音
export const useMuteVolume = () =>
  useRequest<void, MuteVolumeProps>(
    {
      url: NodeIPCServerUrl.SystemVolumeMute,
      method: 'post',
    },
    {
      manual: true,
    }
  );
