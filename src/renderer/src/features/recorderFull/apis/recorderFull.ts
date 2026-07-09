import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import { RecorderFullOpenResponse } from '../../../../../main/utils/nodeServer/server/recorderFull/open';
import { RecorderFullCloseResponse } from '../../../../../main/utils/nodeServer/server/recorderFull/close';
import { RecorderFullShowResponse } from '../../../../../main/utils/nodeServer/server/recorderFull/show';
import { RecorderFullHideResponse } from '../../../../../main/utils/nodeServer/server/recorderFull/hide';
import {
  RecorderFullDownloadVideoRequest,
  RecorderFullDownloadVideoResponse,
} from '../../../../../main/utils/nodeServer/server/recorderFull/downloadVideo';
import {
  RecorderFullGetDesktopCapturerSourceResponse,
} from '../../../../../main/utils/nodeServer/server/recorderFull/getDesktopCapturerSource';

// info 打开全屏录制窗口
export const useRecorderFullOpen = () =>
  useRequest<RecorderFullOpenResponse>(
    {
      url: NodeIPCServerUrl.RecorderFullOpen,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 关闭全屏录制窗口
export const useRecorderFullClose = () =>
  useRequest<RecorderFullCloseResponse>(
    {
      url: NodeIPCServerUrl.RecorderFullClose,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 显示全屏录制窗口
export const useRecorderFullShow = () =>
  useRequest<RecorderFullShowResponse>(
    {
      url: NodeIPCServerUrl.RecorderFullShow,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 隐藏全屏录制窗口
export const useRecorderFullHide = () =>
  useRequest<RecorderFullHideResponse>(
    {
      url: NodeIPCServerUrl.RecorderFullHide,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 下载录制视频
export const useRecorderFullDownloadVideo = () =>
  useRequest<
    RecorderFullDownloadVideoResponse,
    RecorderFullDownloadVideoRequest
  >(
    {
      url: NodeIPCServerUrl.RecorderFullDownloadVideo,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 获取桌面捕获源（主显示器）
export const useRecorderFullGetDesktopSource = () =>
  useRequest<RecorderFullGetDesktopCapturerSourceResponse>(
    {
      url: NodeIPCServerUrl.RecorderFullGetDesktopSource,
      method: 'post',
    },
    {
      manual: true,
    },
  );
