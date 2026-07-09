import { NodeIPCServerUrl } from '../../../../consts/request';
import { usePageRequest } from '../../../../hooks/usePageRequest';
import { ExtendedOptions, useRequest } from '../../../../hooks/useRequest';
import { KnexQueryReturn } from '../../../../../../main/utils/sqlite3/knex';

import type { AIMediaConversationModel } from '../../../../../../main/utils/nodeServer/types/ai/media';
import type { AIMediaMessageModel } from '../../../../../../main/utils/nodeServer/types/ai/media';
import type { AIMediaTaskModel } from '../../../../../../main/utils/nodeServer/types/ai/media';

import type { AIMediaMusicActiveKeyGetRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/activeKeyGet';
import type { AIMediaMusicActiveKeySetRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/activeKeySet';
import type { AIMediaMusicConversationCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/conversationCreate';
import type { AIMediaMusicConversationDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/conversationDel';
import type { AIMediaMusicConversationDetailRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/conversationDetail';
import type { AIMediaMusicConversationEditRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/conversationEdit';
import type { AIMediaMusicConversationListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/conversationList';
import type { AIMediaMusicMessageCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/messageCreate';
import type { AIMediaMusicMessageDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/messageDel';
import type { AIMediaMusicMessageListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/messageList';
import type { AIMediaMusicTaskCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/taskCreate';
import type { AIMediaMusicTaskDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/taskDel';
import type { AIMediaMusicTaskListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/music/taskList';

export type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaTaskModel,
  AIMediaMusicActiveKeyGetRequest,
  AIMediaMusicActiveKeySetRequest,
  AIMediaMusicConversationCreateRequest,
  AIMediaMusicConversationDelRequest,
  AIMediaMusicConversationDetailRequest,
  AIMediaMusicConversationEditRequest,
  AIMediaMusicConversationListRequest,
  AIMediaMusicMessageCreateRequest,
  AIMediaMusicMessageDelRequest,
  AIMediaMusicMessageListRequest,
  AIMediaMusicTaskCreateRequest,
  AIMediaMusicTaskDelRequest,
  AIMediaMusicTaskListRequest,
};

// info获取音乐媒体模块：当前激活的会话 key
export const useAIMediaMusicActiveKeyGet = () =>
  useRequest<string | undefined, AIMediaMusicActiveKeyGetRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicActiveKeyGet,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

// info设置音乐媒体模块：当前激活的会话 key
export const useAIMediaMusicActiveKeySet = (
  initConfig: AIMediaMusicActiveKeySetRequest,
) =>
  useRequest<string, AIMediaMusicActiveKeySetRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicActiveKeySet,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建音乐媒体模块：会话（仅创建会话，不自动创建默认消息）
export const useAIMediaMusicConversationCreate = (
  initConfig: AIMediaMusicConversationCreateRequest,
) =>
  useRequest<AIMediaConversationModel, AIMediaMusicConversationCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicConversationCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取音乐媒体模块：会话列表（分页）
export const useAIMediaMusicConversationList = (
  initConfig?: AIMediaMusicConversationListRequest,
  options?: ExtendedOptions,
) =>
  usePageRequest<
    KnexQueryReturn<AIMediaConversationModel>,
    AIMediaMusicConversationListRequest
  >(
    {
      url: NodeIPCServerUrl.AIMediaMusicConversationList,
      method: 'post',
      data: initConfig || { page: 1, pageSize: 20 },
    },
    options,
  );

// info获取音乐媒体模块：会话详情
export const useAIMediaMusicConversationDetail = (
  initConfig: AIMediaMusicConversationDetailRequest,
) =>
  useRequest<
    AIMediaConversationModel | undefined,
    AIMediaMusicConversationDetailRequest
  >(
    {
      url: NodeIPCServerUrl.AIMediaMusicConversationDetail,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info编辑音乐媒体模块：会话信息
export const useAIMediaMusicConversationEdit = (
  initConfig: AIMediaMusicConversationEditRequest,
) =>
  useRequest<string, AIMediaMusicConversationEditRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicConversationEdit,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info删除音乐媒体模块：会话（同时清理会话下的消息与任务）
export const useAIMediaMusicConversationDel = (
  initConfig: AIMediaMusicConversationDelRequest,
) =>
  useRequest<string, AIMediaMusicConversationDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicConversationDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建音乐媒体模块：会话消息
export const useAIMediaMusicMessageCreate = (
  initConfig: AIMediaMusicMessageCreateRequest,
) =>
  useRequest<AIMediaMessageModel, AIMediaMusicMessageCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicMessageCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取音乐媒体模块：会话消息列表（分页，默认 pageSize=1000）
export const useAIMediaMusicMessageList = (
  initConfig: AIMediaMusicMessageListRequest,
) =>
  useRequest<AIMediaMessageModel[], AIMediaMusicMessageListRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicMessageList,
      method: 'post',
      data: {
        ...initConfig,
        page: initConfig.page ?? 1,
        pageSize: initConfig.pageSize ?? 1000,
      },
    },
    { manual: true },
  );

// info删除音乐媒体模块：单条消息
export const useAIMediaMusicMessageDel = (
  initConfig: AIMediaMusicMessageDelRequest,
) =>
  useRequest<string, AIMediaMusicMessageDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicMessageDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建音乐媒体模块：任务记录
export const useAIMediaMusicTaskCreate = (
  initConfig: AIMediaMusicTaskCreateRequest,
) =>
  useRequest<AIMediaTaskModel, AIMediaMusicTaskCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicTaskCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取音乐媒体模块：会话任务列表
export const useAIMediaMusicTaskList = (
  initConfig: AIMediaMusicTaskListRequest,
) =>
  useRequest<AIMediaTaskModel[], AIMediaMusicTaskListRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicTaskList,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info删除音乐媒体模块：单条任务记录
export const useAIMediaMusicTaskDel = (
  initConfig: AIMediaMusicTaskDelRequest,
) =>
  useRequest<string, AIMediaMusicTaskDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaMusicTaskDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );
