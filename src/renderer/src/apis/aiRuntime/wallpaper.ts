// info 壁纸 AI API — 非流式 hooks + SSE 流式对话
// info SSE 流式类型与 fetch 函数拆分至 wallpaperStream.ts

import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  WallpaperRecommendRequest,
  WallpaperRecommendResponse,
} from '../../../../main/utils/nodeServer/server/wallpaper/ai/recommend';
import type {
  WallpaperStyleMatchRequest,
  WallpaperStyleMatchResponse,
} from '../../../../main/utils/nodeServer/server/wallpaper/ai/styleMatch';
import type {
  WallpaperKeywordsRequest,
  WallpaperKeywordsResponse,
} from '../../../../main/utils/nodeServer/server/wallpaper/ai/keywords';
import { useCallback } from 'react';

// info SSE 流式类型与函数（re-export 保持调用方导入路径不变）
export {
  fetchWallpaperAiStream,
  type WallpaperChatRequest,
  type WallpaperChatSseEvent,
} from './wallpaperStream';

// info AI 接口统一超时时间（30 分钟，含工具执行）
const AI_TIMEOUT = 1800000;

// info 壁纸 AI 对话（非流式兼容模式）
export const useWallpaperAIChat = () => {
  const [data, fetch] = useRequest<
    {
      data: {
        events: Array<{
          type: string;
          content?: string;
          [key: string]: unknown;
        }>;
      };
    },
    { message: string }
  >(
    {
      url: NodeIPCServerUrl.WallpaperAIChat,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: true },
  );

  const chat = useCallback(
    async (message: string) => {
      return fetch({ data: { message } });
    },
    [fetch],
  );

  return { data, chat };
};

// info 壁纸推荐
export const useWallpaperAIRecommend = () => {
  const [data, fetch] = useRequest<
    { data: WallpaperRecommendResponse },
    WallpaperRecommendRequest
  >(
    {
      url: NodeIPCServerUrl.WallpaperAIRecommend,
      method: 'post',
    },
    { manual: true },
  );

  const recommend = useCallback(
    async (params: WallpaperRecommendRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, recommend };
};

// info 壁纸风格匹配
export const useWallpaperAIStyleMatch = () => {
  const [data, fetch] = useRequest<
    { data: WallpaperStyleMatchResponse },
    WallpaperStyleMatchRequest
  >(
    {
      url: NodeIPCServerUrl.WallpaperAIStyleMatch,
      method: 'post',
    },
    { manual: true },
  );

  const matchStyle = useCallback(
    async (params: WallpaperStyleMatchRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, matchStyle };
};

// info 壁纸关键词生成
export const useWallpaperAIKeywords = () => {
  const [data, fetch] = useRequest<
    { data: WallpaperKeywordsResponse },
    WallpaperKeywordsRequest
  >(
    {
      url: NodeIPCServerUrl.WallpaperAIKeywords,
      method: 'post',
    },
    { manual: true },
  );

  const generateKeywords = useCallback(
    async (params: WallpaperKeywordsRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, generateKeywords };
};

// info 壁纸 Skills 列表
export const useWallpaperAISkills = () =>
  useRequest<{
    data: {
      skills: Array<{
        slug: string;
        name: string;
        description: string;
        enabled: boolean;
      }>;
    };
  }>(
    {
      url: NodeIPCServerUrl.WallpaperAISkills,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: false },
  );
