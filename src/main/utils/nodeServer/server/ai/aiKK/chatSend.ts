import { LogicFuncProps } from '../../../router';
import { getAIKKChatQueueService } from '../../../../aiKK';

/** 发送消息请求参数 */
interface ChatSendRequest {
  /** 消息内容 */
  message: string;
  /** 请求 ID */
  requestId?: string;
}

/** 发送消息响应 */
interface ChatSendResponse {
  /** 是否成功 */
  success: boolean;
  /** RPC 结果 */
  result?: unknown;
  /** 错误信息 */
  error?: string;
}

/** 发送消息请求类型 */
type ChatSendProps = LogicFuncProps<ChatSendResponse, ChatSendRequest>;

/** 精灵球发送聊天消息 */
export default async function (
  requestData: ChatSendProps,
): Promise<ChatSendResponse> {
  /** 解构请求体 */
  const {
    requestBody: { body },
  } = requestData;

  try {
    /** 调用队列服务发送消息 */
    const result = getAIKKChatQueueService().enqueueDetached({
      message: body.message,
      requestId: body.requestId,
      source: 'chat-send',
    });
    return { success: true, result };
  } catch (error) {
    /** 标准化错误信息 */
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }
}
