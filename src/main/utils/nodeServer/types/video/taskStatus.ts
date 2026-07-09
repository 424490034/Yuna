export enum VideoTaskStatus {
  WaitFormat = 'waitFormat',
  Formating = 'formating',
  Done = 'done',
  Error = 'error',
}

export const VideoTaskStatusDict = {
  [VideoTaskStatus.WaitFormat]: '未开始',
  [VideoTaskStatus.Formating]: '转码中',
  [VideoTaskStatus.Done]: '转码完成',
  [VideoTaskStatus.Error]: '转码错误',
};

export const VideoTaskStatusOptions = [
  {
    label: VideoTaskStatusDict[VideoTaskStatus.WaitFormat],
    value: VideoTaskStatus.WaitFormat,
  },
  {
    label: VideoTaskStatusDict[VideoTaskStatus.Formating],
    value: VideoTaskStatus.Formating,
  },
  {
    label: VideoTaskStatusDict[VideoTaskStatus.Done],
    value: VideoTaskStatus.Done,
  },
  {
    label: VideoTaskStatusDict[VideoTaskStatus.Error],
    value: VideoTaskStatus.Error,
  },
];
