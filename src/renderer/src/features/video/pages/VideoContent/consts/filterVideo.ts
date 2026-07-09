import { VideoTaskStatus } from '../../../../../../../main/utils/nodeServer/types/video/taskStatus';

export enum VideoFilterStatus {
  Wait = 'wait',
  Done = 'done',
  Error = 'error',
}

export const VideoFilterStatusDict = {
  [VideoFilterStatus.Wait]: '待转码',
  [VideoFilterStatus.Error]: '转码错误',
  [VideoFilterStatus.Done]: '转码完成',
};

export const VideoFilterStatusOptions = [
  {
    label: VideoFilterStatusDict[VideoFilterStatus.Wait],
    value: VideoFilterStatus.Wait,
  },
  {
    label: VideoFilterStatusDict[VideoFilterStatus.Error],
    value: VideoFilterStatus.Error,
  },
  {
    label: VideoFilterStatusDict[VideoFilterStatus.Done],
    value: VideoFilterStatus.Done,
  },
];

export const FilterToVideoStatus = {
  [VideoFilterStatus.Wait]: [
    VideoTaskStatus.WaitFormat,
    VideoTaskStatus.Formating,
  ],
  [VideoFilterStatus.Error]: [VideoTaskStatus.Error],
  [VideoFilterStatus.Done]: [VideoTaskStatus.Done],
};
