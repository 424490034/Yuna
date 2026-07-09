/**
 * Session API Hooks
 * 基于 useRequest 封装的会话相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 会话列表参数 */
interface SessionListParams {
  /* 限制数量 */
  limit?: number;
}

/* 会话项 */
interface SessionItem {
  /* 会话标识 */
  key: string;
  /* Agent ID */
  agentId?: string;
  /* 标题 */
  title?: string;
  /* 最后活跃时间 */
  lastActiveAt?: number;
  /* 消息数 */
  messageCount?: number;
}

/* 会话列表响应 */
interface SessionListResponse {
  /* 是否成功 */
  success?: boolean;
  /* 会话列表 */
  result?: SessionItem[];
  /* 错误信息 */
  error?: string;
}

/* 会话历史参数 */
interface SessionHistoryParams {
  /* 会话标识 */
  sessionKey: string;
  /* 限制数量 */
  limit?: number;
}

/* 会话详情响应 */
interface SessionHistoryResponse {
  /* 是否成功 */
  success?: boolean;
  /* 消息列表 */
  result?: {
    messages?: unknown[];
    thinkingLevel?: string;
  };
  /* 错误信息 */
  error?: string;
}

/* 删除会话参数 */
interface SessionDeleteParams {
  /* 会话标识 */
  sessionKey: string;
}

/* 删除会话响应 */
interface SessionDeleteResponse {
  /* 是否成功 */
  success: boolean;
  /* 错误信息 */
  error?: string;
}

/* 会话属性修改参数 */
interface SessionPatchParams {
  /* 会话标识 */
  sessionKey: string;
  /* 模型覆盖 */
  model?: string | null;
  /* 思考等级 */
  thinkingLevel?: string;
  /* 会话标签 */
  label?: string;
}

/* 会话属性修改响应 */
interface SessionPatchResponse {
  /* 是否成功 */
  success: boolean;
  /* 错误信息 */
  error?: string;
}

export type {
  SessionListParams,
  SessionItem,
  SessionListResponse,
  SessionHistoryParams,
  SessionHistoryResponse,
  SessionDeleteParams,
  SessionDeleteResponse,
  SessionPatchParams,
  SessionPatchResponse,
};

/* 获取会话列表（手动触发） */
export const useSessionList = () =>
  useRequest<SessionListResponse, SessionListParams>({
    url: NodeIPCServerUrl.OpenClawSessionsList,
    method: 'get',
  }, { manual: true });

/* 获取会话历史（手动触发） */
export const useSessionHistory = () =>
  useRequest<SessionHistoryResponse, SessionHistoryParams>({
    url: NodeIPCServerUrl.OpenClawSessionsHistory,
    method: 'post',
  }, { manual: true });

/* 删除会话（手动触发） */
export const useSessionDelete = () =>
  useRequest<SessionDeleteResponse, SessionDeleteParams>({
    url: NodeIPCServerUrl.OpenClawSessionsDel,
    method: 'post',
  }, { manual: true });

/* 修改会话属性（手动触发） */
export const useSessionPatch = () =>
  useRequest<SessionPatchResponse, SessionPatchParams>({
    url: NodeIPCServerUrl.OpenClawSessionsPatch,
    method: 'post',
  }, { manual: true });
