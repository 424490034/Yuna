import type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaTaskModel,
} from '../../../types/ai/media';
import { AIMediaStore } from './base';

const TYPE = 'music' as const;

export const getActiveConversationKey = () =>
  AIMediaStore.getActiveConversationKey(TYPE);

export const setActiveConversationKey = (activeKey: string) =>
  AIMediaStore.setActiveConversationKey(TYPE, activeKey);

export type AIMediaMusicConversationCreate = Omit<
  AIMediaConversationModel,
  'id' | 'createTime' | 'updateTime' | 'type'
>;

export const createConversation = (data: AIMediaMusicConversationCreate) =>
  AIMediaStore.createConversation({ ...data, type: TYPE });

export const getConversationList = (page: number = 1, pageSize: number = 20) =>
  AIMediaStore.getConversationListByType(TYPE, page, pageSize);

export const getConversationBySessionKey = (sessionKey: string) =>
  AIMediaStore.getConversationBySessionKey(TYPE, sessionKey);

export const getConversationDetail = async (id: number) => {
  const result = await AIMediaStore.querySql<AIMediaConversationModel>({
    name: AIMediaStore.modelConversationKey,
    where: ['id', id],
    andWhere: [['type', TYPE]],
    page: 1,
    pageSize: 1,
  });
  return result.list[0];
};

export type AIMediaMusicConversationUpdate = Partial<
  Pick<AIMediaConversationModel, 'sessionKey' | 'name' | 'provider' | 'inputValue'>
>;

export const updateConversation = (id: number, data: AIMediaMusicConversationUpdate) =>
  AIMediaStore.updateConversation(id, data);

export const deleteConversation = (id: number) => AIMediaStore.deleteConversation(id);

export type AIMediaMusicMessageCreate = Omit<
  AIMediaMessageModel,
  'id' | 'createTime' | 'updateTime'
>;

export const createMessage = (data: AIMediaMusicMessageCreate) =>
  AIMediaStore.createMessage(data);

export const getMessagesByConversationId = (
  main_id: number,
  page?: number,
  pageSize?: number,
) => AIMediaStore.getMessagesByConversationId(main_id, page, pageSize);

export const deleteMessage = (id: number) => AIMediaStore.deleteMessage(id);

export type AIMediaMusicTaskCreate = Omit<
  AIMediaTaskModel,
  'id' | 'createTime' | 'updateTime'
>;

export const createTask = (data: AIMediaMusicTaskCreate) =>
  AIMediaStore.createTask(data);

export const getTasksByConversationId = (main_id: number) =>
  AIMediaStore.getTasksByConversationId(main_id);

export const deleteTask = (id: number) => AIMediaStore.deleteTask(id);
