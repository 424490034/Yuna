export enum SystemPathKeys {
  Desktop = 'desktop',
  Downloads = 'downloads',
  Documents = 'documents',
  Pictures = 'pictures',
  Music = 'music',
  Videos = 'videos',
}

export const SystemPathDict = {
  [SystemPathKeys.Desktop]: '桌面',
  [SystemPathKeys.Downloads]: '下载',
  [SystemPathKeys.Documents]: '文档',
  [SystemPathKeys.Pictures]: '图片',
  [SystemPathKeys.Music]: '音乐',
  [SystemPathKeys.Videos]: '视频',
};

export type SystemPathOption = {
  label: string;
  value: SystemPathKeys;
  path?: string;
};
