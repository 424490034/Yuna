import { LogicFuncProps } from '../../../router';
import { ChatService } from './services/chatService';

/** 获取聊天历史请求参数 */
interface ChatHistoryRequest {
  /** Agent ID（可选，不传则使用配置中的 agentId） */
  agentId?: string;
}

/** 获取聊天历史响应 */
interface ChatHistoryResponse {
  /** 是否成功 */
  success: boolean;
  /** 历史记录 */
  history?: unknown;
  /** 错误信息 */
  error?: string;
}

/** 获取聊天历史请求类型 */
type ChatHistoryProps = LogicFuncProps<ChatHistoryResponse, ChatHistoryRequest>;

/** 获取精灵球聊天历史 */
export default async function (requestData: ChatHistoryProps) {
  /** 解构请求体 */
  const { requestBody: { body } } = requestData;
  /** 获取 ChatService 单例 */
  const service = ChatService.getInstance();
  /** 调用 getHistory 获取聊天历史 */
  return service.getHistory(body.agentId);
}
