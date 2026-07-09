import { VideoFormatStart } from '../../../../../main/utils/nodeServer/server/video/format/start';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 单个转码启动
export const useStartVideoTaskFormat = () =>
  useRequest<void, VideoFormatStart>(
    {
      url: NodeIPCServerUrl.VideoFormatStart,
      method: 'post',
    },
    {
      manual: true,
    }
  );
