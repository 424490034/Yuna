export type AIKKNotifyType =
  | 'user-message'
  | 'agent-response'
  | 'status-update'
  | 'open-model-settings';

export interface AIKKNotifyPayload {
  /** 通知内容 */
  content?: string;
  /** 通知发送方 */
  sender?: string;
  /** 情绪 */
  emotion?: string;
  /** 消息请求 ID */
  requestId?: string;
  /** 附加字段 */
  metadata?: Record<string, unknown>;
}

export interface AIKKNotifyReceiveRequest {
  /** 通知类型 */
  type: AIKKNotifyType;
  /** 通知负载 */
  payload: AIKKNotifyPayload;
  /** 请求 ID */
  requestId?: string;
}

export interface AIKKNotifyReceiveResult {
  /** 是否接受通知 */
  accepted: boolean;
  /** 请求 ID */
  requestId: string | null;
  /** 通知类型 */
  type: AIKKNotifyType | null;
  /** 接收时间 */
  receivedAt: number | null;
}
