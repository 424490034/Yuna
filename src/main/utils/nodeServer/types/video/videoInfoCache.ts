import { VideoFileInfo } from '../../../node/videoInfoGet';

export type VideoInfoCacheType = {
  [name: string]: {
    data: VideoFileInfo;
    cacheTime: number;
  };
};
