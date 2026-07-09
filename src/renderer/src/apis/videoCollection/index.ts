import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

export type PageTypeProps = { page: number; pageSize: number };

export type VideoCollectionInsert = { name: string; sort?: number };

export type VideoCollectionType = {
  id: number;
  name: string;
  sort: number | null;
  updateTime: number | null;
  createTime: number | null;
};

export type VideoCollectionTypeResponse = VideoCollectionType & {
  videos: Array<{
    id: number;
    name: string;
    type?: string;
    remark?: string;
    wallpaperType: string;
    videoPath?: string;
    videoPreviewPath?: string;
    tags: string;
    imagePath?: string;
    animateType?: string;
    imageAnimateType?: string;
    imageAudioType?: string;
    imageAudioPath?: string;
    collectionId: number;
    videoId: number;
  }>;
  videoIds: number[];
};

export const useVideoCollectionAdd = () =>
  useRequest<string, VideoCollectionInsert>(
    { url: NodeIPCServerUrl.VideoCollectionAdd, method: 'post' },
    { manual: true },
  );

export const useVideoCollectionEdit = () =>
  useRequest<string, { id: number } & Partial<VideoCollectionInsert>>(
    { url: NodeIPCServerUrl.VideoCollectionEdit, method: 'post' },
    { manual: true },
  );

export const useVideoCollectionDel = () =>
  useRequest<string, { id: number }>(
    { url: NodeIPCServerUrl.VideoCollectionDel, method: 'post' },
    { manual: true },
  );

export type VideoCollectionQueryResponse = {
  list: VideoCollectionTypeResponse[];
  page: number;
  pageSize: number;
  total: number;
};

export const useVideoCollectionQuery = () =>
  useRequest<
    VideoCollectionQueryResponse,
    Partial<PageTypeProps> & { name?: string }
  >(
    { url: NodeIPCServerUrl.VideoCollectionQuery, method: 'post' },
    { manual: true },
  );

export const useVideoCollectionDetail = () =>
  useRequest<VideoCollectionTypeResponse | undefined, { id: number }>(
    { url: NodeIPCServerUrl.VideoCollectionDetail, method: 'post' },
    { manual: true },
  );

export type VideoCollectionBindAssignVideoRequest = { collectionId: number; videoId: number };
export const useVideoCollectionBindAssignVideo = () =>
  useRequest<string, { collectionId: number; path: string; name?: string }>(
    { url: NodeIPCServerUrl.VideoCollectionBindAssignVideo, method: 'post' },
    { manual: true },
  );

export type VideoCollectionDelAssignVideoRequest = { collectionId: number; videoId: number };
export const useVideoCollectionDelAssignVideo = () =>
  useRequest<string, VideoCollectionDelAssignVideoRequest>(
    { url: NodeIPCServerUrl.VideoCollectionDelAssignVideo, method: 'post' },
    { manual: true },
  );

export type VideoCollectionEditAssignVideoRequest = { videoId: number; name: string };
export const useVideoCollectionEditAssignVideo = () =>
  useRequest<string, VideoCollectionEditAssignVideoRequest>(
    { url: NodeIPCServerUrl.VideoCollectionEditAssignVideo, method: 'post' },
    { manual: true },
  );
