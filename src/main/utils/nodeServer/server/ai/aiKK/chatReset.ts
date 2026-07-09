import { LogicFuncProps } from '../../../router';
import { ChatService } from './services/chatService';

/** 重置会话请求参数 */
interface ChatResetRequest {
  /** Agent ID（可选，不传则使用配置中的 agentId） */
  agentId?: string;
}

/** 重置会话响应 */
interface ChatResetResponse {
  /** 是否成功 */
  success: boolean;
  /** 错误信息 */
  error?: string;
}

/** 重置会话请求类型 */
type ChatResetProps = LogicFuncProps<ChatResetResponse, ChatResetRequest>;

/** 重置精灵球会话 */
export default async function (requestData: ChatResetProps) {
  /** 解构请求体 */
  const { requestBody: { body } } = requestData;
  /** 获取 ChatService 单例 */
  const service = ChatService.getInstance();
  /** 调用 resetSession 重置会话 */
  return service.resetSession(body.agentId);
}
