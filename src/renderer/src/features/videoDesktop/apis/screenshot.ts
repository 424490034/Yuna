import {
  VideoBatchScreenshotRequest,
  VideoBatchScreenshotResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/videoBatchScreenshot';
import {
  VideoScreenshotRequest,
  VideoScreenshotResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/videoScreenshot';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 视频截图获取
export const useVideoScreenshot = () =>
  useRequest<VideoScreenshotResponse, VideoScreenshotRequest>(
    {
      url: NodeIPCServerUrl.VideoScreenshot,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 批量视频截图获取
export const useBatchVideoScreenshot = () =>
  useRequest<VideoBatchScreenshotResponse, VideoBatchScreenshotRequest>(
    {
      url: NodeIPCServerUrl.VideoBatchScreenshot,
      method: 'post',
    },
    {
      manual: true,
    }
  );
