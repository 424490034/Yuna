import { NodeIPCServerUrl } from '../../../../consts/request';
import { usePageRequest } from '../../../../hooks/usePageRequest';
import { ExtendedOptions, useRequest } from '../../../../hooks/useRequest';
import { KnexQueryReturn } from '../../../../../../main/utils/sqlite3/knex';

import type { AIMediaConversationModel } from '../../../../../../main/utils/nodeServer/types/ai/media';
import type { AIMediaMessageModel } from '../../../../../../main/utils/nodeServer/types/ai/media';
import type { AIMediaTaskModel } from '../../../../../../main/utils/nodeServer/types/ai/media';

import type { AIMediaVideoActiveKeyGetRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/activeKeyGet';
import type { AIMediaVideoActiveKeySetRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/activeKeySet';
import type { AIMediaVideoConversationCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/conversationCreate';
import type { AIMediaVideoConversationDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/conversationDel';
import type { AIMediaVideoConversationDetailRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/conversationDetail';
import type { AIMediaVideoConversationEditRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/conversationEdit';
import type { AIMediaVideoConversationListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/conversationList';
import type { AIMediaVideoMessageCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/messageCreate';
import type { AIMediaVideoMessageDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/messageDel';
import type { AIMediaVideoMessageListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/messageList';
import type { AIMediaVideoTaskCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/taskCreate';
import type { AIMediaVideoTaskDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/taskDel';
import type { AIMediaVideoTaskListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/video/taskList';

export type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaTaskModel,
  AIMediaVideoActiveKeyGetRequest,
  AIMediaVideoActiveKeySetRequest,
  AIMediaVideoConversationCreateRequest,
  AIMediaVideoConversationDelRequest,
  AIMediaVideoConversationDetailRequest,
  AIMediaVideoConversationEditRequest,
  AIMediaVideoConversationListRequest,
  AIMediaVideoMessageCreateRequest,
  AIMediaVideoMessageDelRequest,
  AIMediaVideoMessageListRequest,
  AIMediaVideoTaskCreateRequest,
  AIMediaVideoTaskDelRequest,
  AIMediaVideoTaskListRequest,
};

// info获取视频媒体模块：当前激活的会话 key
export const useAIMediaVideoActiveKeyGet = () =>
  useRequest<string | undefined, AIMediaVideoActiveKeyGetRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoActiveKeyGet,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

// info设置视频媒体模块：当前激活的会话 key
export const useAIMediaVideoActiveKeySet = (
  initConfig: AIMediaVideoActiveKeySetRequest,
) =>
  useRequest<string, AIMediaVideoActiveKeySetRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoActiveKeySet,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建视频媒体模块：会话（仅创建会话，不自动创建默认消息）
export const useAIMediaVideoConversationCreate = (
  initConfig: AIMediaVideoConversationCreateRequest,
) =>
  useRequest<AIMediaConversationModel, AIMediaVideoConversationCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoConversationCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取视频媒体模块：会话列表（分页）
export const useAIMediaVideoConversationList = (
  initConfig?: AIMediaVideoConversationListRequest,
  options?: ExtendedOptions,
) =>
  usePageRequest<
    KnexQueryReturn<AIMediaConversationModel>,
    AIMediaVideoConversationListRequest
  >(
    {
      url: NodeIPCServerUrl.AIMediaVideoConversationList,
      method: 'post',
      data: initConfig || { page: 1, pageSize: 20 },
    },
    options,
  );

// info获取视频媒体模块：会话详情
export const useAIMediaVideoConversationDetail = (
  initConfig: AIMediaVideoConversationDetailRequest,
) =>
  useRequest<
    AIMediaConversationModel | undefined,
    AIMediaVideoConversationDetailRequest
  >(
    {
      url: NodeIPCServerUrl.AIMediaVideoConversationDetail,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info编辑视频媒体模块：会话信息
export const useAIMediaVideoConversationEdit = (
  initConfig: AIMediaVideoConversationEditRequest,
) =>
  useRequest<string, AIMediaVideoConversationEditRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoConversationEdit,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info删除视频媒体模块：会话（同时清理会话下的消息与任务）
export const useAIMediaVideoConversationDel = (
  initConfig: AIMediaVideoConversationDelRequest,
) =>
  useRequest<string, AIMediaVideoConversationDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoConversationDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建视频媒体模块：会话消息
export const useAIMediaVideoMessageCreate = (
  initConfig: AIMediaVideoMessageCreateRequest,
) =>
  useRequest<AIMediaMessageModel, AIMediaVideoMessageCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoMessageCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取视频媒体模块：会话消息列表（分页，默认 pageSize=1000）
export const useAIMediaVideoMessageList = (
  initConfig: AIMediaVideoMessageListRequest,
) =>
  useRequest<AIMediaMessageModel[], AIMediaVideoMessageListRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoMessageList,
      method: 'post',
      data: {
        ...initConfig,
        page: initConfig.page ?? 1,
        pageSize: initConfig.pageSize ?? 1000,
      },
    },
    { manual: true },
  );

// info删除视频媒体模块：单条消息
export const useAIMediaVideoMessageDel = (
  initConfig: AIMediaVideoMessageDelRequest,
) =>
  useRequest<string, AIMediaVideoMessageDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoMessageDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建视频媒体模块：任务记录
export const useAIMediaVideoTaskCreate = (
  initConfig: AIMediaVideoTaskCreateRequest,
) =>
  useRequest<AIMediaTaskModel, AIMediaVideoTaskCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoTaskCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取视频媒体模块：会话任务列表
export const useAIMediaVideoTaskList = (
  initConfig: AIMediaVideoTaskListRequest,
) =>
  useRequest<AIMediaTaskModel[], AIMediaVideoTaskListRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoTaskList,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info删除视频媒体模块：单条任务记录
export const useAIMediaVideoTaskDel = (
  initConfig: AIMediaVideoTaskDelRequest,
) =>
  useRequest<string, AIMediaVideoTaskDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaVideoTaskDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );
