/**
 * Chat API Hooks
 * 基于 useRequest 封装的聊天相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 发送聊天消息参数 */
interface ChatSendParams {
  /* 会话标识 */
  sessionKey: string;
  /* 消息内容 */
  message: string;
  /* 是否投递 */
  deliver?: boolean;
  /* 附加文件 */
  attachments?: Array<{ path: string; name: string; mimeType?: string }>;
}

/* 发送带媒体消息的附件参数 */
interface ChatSendWithMediaItem {
  /* 文件路径 */
  filePath: string;
  /* MIME 类型 */
  mimeType: string;
  /* 文件名 */
  fileName: string;
}

/* 发送带媒体消息参数 */
interface ChatSendWithMediaParams {
  /* 会话标识 */
  sessionKey: string;
  /* 消息内容 */
  message: string;
  /* 是否投递 */
  deliver?: boolean;
  /* 幂等键 */
  idempotencyKey?: string;
  /* 媒体附件 */
  media?: ChatSendWithMediaItem[];
  /* 启用技能 */
  skills?: string[];
}

/* 发送响应 */
interface ChatSendResponse {
  /* 是否成功 */
  success: boolean;
  /* 运行 ID */
  result?: { runId?: string };
  /* 错误信息 */
  error?: string;
}

export type {
  ChatSendParams,
  ChatSendWithMediaParams,
  ChatSendResponse,
};

/* 发送聊天消息（手动触发） */
export const useChatSend = () =>
  useRequest<ChatSendResponse, ChatSendParams>({
    url: NodeIPCServerUrl.OpenClawChatSend,
    method: 'post',
  }, { manual: true });

/* 发送带媒体消息（手动触发） */
export const useChatSendWithMedia = () =>
  useRequest<ChatSendResponse, ChatSendWithMediaParams>({
    url: NodeIPCServerUrl.OpenClawChatSendWithMedia,
    method: 'post',
  }, { manual: true });
