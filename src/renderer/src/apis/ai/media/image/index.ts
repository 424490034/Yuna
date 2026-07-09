import { NodeIPCServerUrl } from '../../../../consts/request';
import { usePageRequest } from '../../../../hooks/usePageRequest';
import { ExtendedOptions, useRequest } from '../../../../hooks/useRequest';
import { KnexQueryReturn } from '../../../../../../main/utils/sqlite3/knex';

import type { AIMediaConversationModel } from '../../../../../../main/utils/nodeServer/types/ai/media';
import type { AIMediaMessageModel } from '../../../../../../main/utils/nodeServer/types/ai/media';
import type { AIMediaTaskModel } from '../../../../../../main/utils/nodeServer/types/ai/media';

import type { AIMediaImageActiveKeyGetRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/activeKeyGet';
import type { AIMediaImageActiveKeySetRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/activeKeySet';
import type { AIMediaImageConversationCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/conversationCreate';
import type { AIMediaImageConversationDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/conversationDel';
import type { AIMediaImageConversationDetailRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/conversationDetail';
import type { AIMediaImageConversationEditRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/conversationEdit';
import type { AIMediaImageConversationListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/conversationList';
import type { AIMediaImageMessageCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/messageCreate';
import type { AIMediaImageMessageDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/messageDel';
import type { AIMediaImageMessageListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/messageList';
import type { AIMediaImageTaskCreateRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/taskCreate';
import type { AIMediaImageTaskDelRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/taskDel';
import type { AIMediaImageTaskListRequest } from '../../../../../../main/utils/nodeServer/server/ai/media/image/taskList';

export type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaTaskModel,
  AIMediaImageActiveKeyGetRequest,
  AIMediaImageActiveKeySetRequest,
  AIMediaImageConversationCreateRequest,
  AIMediaImageConversationDelRequest,
  AIMediaImageConversationDetailRequest,
  AIMediaImageConversationEditRequest,
  AIMediaImageConversationListRequest,
  AIMediaImageMessageCreateRequest,
  AIMediaImageMessageDelRequest,
  AIMediaImageMessageListRequest,
  AIMediaImageTaskCreateRequest,
  AIMediaImageTaskDelRequest,
  AIMediaImageTaskListRequest,
};

// info获取图片媒体模块：当前激活的会话 key
export const useAIMediaImageActiveKeyGet = () =>
  useRequest<string | undefined, AIMediaImageActiveKeyGetRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageActiveKeyGet,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

// info设置图片媒体模块：当前激活的会话 key
export const useAIMediaImageActiveKeySet = (
  initConfig: AIMediaImageActiveKeySetRequest,
) =>
  useRequest<string, AIMediaImageActiveKeySetRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageActiveKeySet,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建图片媒体模块：会话（仅创建会话，不自动创建默认消息）
export const useAIMediaImageConversationCreate = (
  initConfig: AIMediaImageConversationCreateRequest,
) =>
  useRequest<AIMediaConversationModel, AIMediaImageConversationCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageConversationCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取图片媒体模块：会话列表（分页）
export const useAIMediaImageConversationList = (
  initConfig?: AIMediaImageConversationListRequest,
  options?: ExtendedOptions,
) =>
  usePageRequest<
    KnexQueryReturn<AIMediaConversationModel>,
    AIMediaImageConversationListRequest
  >(
    {
      url: NodeIPCServerUrl.AIMediaImageConversationList,
      method: 'post',
      data: initConfig || { page: 1, pageSize: 20 },
    },
    options,
  );

// info获取图片媒体模块：会话详情
export const useAIMediaImageConversationDetail = (
  initConfig: AIMediaImageConversationDetailRequest,
) =>
  useRequest<
    AIMediaConversationModel | undefined,
    AIMediaImageConversationDetailRequest
  >(
    {
      url: NodeIPCServerUrl.AIMediaImageConversationDetail,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info编辑图片媒体模块：会话信息
export const useAIMediaImageConversationEdit = (
  initConfig: AIMediaImageConversationEditRequest,
) =>
  useRequest<string, AIMediaImageConversationEditRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageConversationEdit,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info删除图片媒体模块：会话（同时清理会话下的消息与任务）
export const useAIMediaImageConversationDel = (
  initConfig: AIMediaImageConversationDelRequest,
) =>
  useRequest<string, AIMediaImageConversationDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageConversationDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建图片媒体模块：会话消息
export const useAIMediaImageMessageCreate = (
  initConfig: AIMediaImageMessageCreateRequest,
) =>
  useRequest<AIMediaMessageModel, AIMediaImageMessageCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageMessageCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取图片媒体模块：会话消息列表（分页，默认 pageSize=1000）
export const useAIMediaImageMessageList = (
  initConfig: AIMediaImageMessageListRequest,
) =>
  useRequest<AIMediaMessageModel[], AIMediaImageMessageListRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageMessageList,
      method: 'post',
      data: {
        ...initConfig,
        page: initConfig.page ?? 1,
        pageSize: initConfig.pageSize ?? 1000,
      },
    },
    { manual: true },
  );

// info删除图片媒体模块：单条消息
export const useAIMediaImageMessageDel = (
  initConfig: AIMediaImageMessageDelRequest,
) =>
  useRequest<string, AIMediaImageMessageDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageMessageDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info创建图片媒体模块：任务记录
export const useAIMediaImageTaskCreate = (
  initConfig: AIMediaImageTaskCreateRequest,
) =>
  useRequest<AIMediaTaskModel, AIMediaImageTaskCreateRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageTaskCreate,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info获取图片媒体模块：会话任务列表
export const useAIMediaImageTaskList = (
  initConfig: AIMediaImageTaskListRequest,
) =>
  useRequest<AIMediaTaskModel[], AIMediaImageTaskListRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageTaskList,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info删除图片媒体模块：单条任务记录
export const useAIMediaImageTaskDel = (
  initConfig: AIMediaImageTaskDelRequest,
) =>
  useRequest<string, AIMediaImageTaskDelRequest>(
    {
      url: NodeIPCServerUrl.AIMediaImageTaskDel,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );
