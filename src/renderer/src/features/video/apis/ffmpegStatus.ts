import type { VideoFfmpegStatusResp } from '../../../../../main/utils/nodeServer/server/video/format/ffmpegStatus';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 查询 FFmpeg 运行时是否可用（光影工坊开始转码前预检）
export const useVideoFfmpegStatus = () =>
  useRequest<VideoFfmpegStatusResp, void>(
    {
      url: NodeIPCServerUrl.VideoFfmpegStatus,
      method: 'post',
    },
    {
      manual: true,
    },
  );
