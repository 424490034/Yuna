import {
  SunoGenerateMusicRequest,
  SunoGenerateMusicResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/generateMusic';
import {
  SunoGenerateLyricsRequest,
  SunoGenerateLyricsResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/generateLyrics';
import {
  SunoUploadAudioRequest,
  SunoUploadAudioResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/uploadAudio';
import {
  SunoConcatMusicRequest,
  SunoConcatMusicResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/concatMusic';
import {
  SunoGetTaskRequest,
  SunoGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/getTask';
import {
  SunoGetFeedRequest,
  SunoGetFeedResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/getFeed';
import {
  SunoFetchTasksRequest,
  SunoFetchTasksResponse,
} from '../../../../../main/utils/nodeServer/server/ai/music/suno/fetchTasks';

import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Suno 音乐生成
export const useSunoGenerateMusic = () =>
  useRequest<SunoGenerateMusicResponse, SunoGenerateMusicRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoGenerateMusic,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Suno 歌词生成
export const useSunoGenerateLyrics = () =>
  useRequest<SunoGenerateLyricsResponse, SunoGenerateLyricsRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoGenerateLyrics,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Suno 音频上传
export const useSunoUploadAudio = () =>
  useRequest<SunoUploadAudioResponse, SunoUploadAudioRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoUploadAudio,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Suno 音乐拼接
export const useSunoConcatMusic = () =>
  useRequest<SunoConcatMusicResponse, SunoConcatMusicRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoConcatMusic,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Suno 任务查询
export const useSunoGetTask = () =>
  useRequest<SunoGetTaskResponse, SunoGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Suno Feed流查询
export const useSunoGetFeed = () =>
  useRequest<SunoGetFeedResponse, SunoGetFeedRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoGetFeed,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Suno 批量任务查询
export const useSunoFetchTasks = () =>
  useRequest<SunoFetchTasksResponse, SunoFetchTasksRequest>(
    {
      url: NodeIPCServerUrl.AIMusicSunoFetchTasks,
      method: 'post',
    },
    {
      manual: true,
    },
  );
