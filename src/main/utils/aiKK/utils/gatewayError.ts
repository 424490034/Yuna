export type AIKKChatErrorCode =
  | 'AIKK_GATEWAY_DISCONNECTED'
  | 'AIKK_AGENT_NOT_FOUND'
  | 'AIKK_SESSION_KEY_NOT_FOUND'
  | 'AIKK_EVENT_ORDER_ERROR'
  | 'AIKK_MESSAGE_INVALID'
  | 'AIKK_RPC_ERROR';

export class AIKKChatError extends Error {
  /** 错误码 */
  readonly code: AIKKChatErrorCode;

  constructor(code: AIKKChatErrorCode, message: string) {
    super(message);
    this.name = 'AIKKChatError';
    this.code = code;
  }
}

/** 判断是否事件顺序异常 */
export const isAIKKEventOrderError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  return /unexpected event order|event order/i.test(message);
};

/** 归一化聊天错误 */
export const normalizeAIKKChatError = (error: unknown): AIKKChatError => {
  if (error instanceof AIKKChatError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  if (isAIKKEventOrderError(error)) {
    return new AIKKChatError('AIKK_EVENT_ORDER_ERROR', message);
  }

  return new AIKKChatError('AIKK_RPC_ERROR', message);
};
