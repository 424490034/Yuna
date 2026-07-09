import { VideoTaskConfig } from '../../../../../main/utils/nodeServer/types/video';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 获取转码任务
export const useGetVideoTaskConfig = () =>
  useRequest<VideoTaskConfig>({
    url: NodeIPCServerUrl.VideoConfigQuery,
    method: 'post',
  });

// info 修改转码相关配置
export const useEditVideoTaskConfig = () =>
  useRequest<VideoTaskConfig, Partial<VideoTaskConfig>>(
    {
      url: NodeIPCServerUrl.VideoConfigEdit,
      method: 'post',
    },
    {
      manual: true,
    }
  );
