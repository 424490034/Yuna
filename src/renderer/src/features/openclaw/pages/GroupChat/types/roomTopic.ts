/**
 * 房间主题事件类型定义
 * 参照 AutoGen Group Chat Topic 与 UI Topic 设计
 * 将消息、流式响应、任务事件、通知事件统一归入 roomId 主题
 */
import type { GroupMessage } from './message';
import type {
  HumanDecisionPoint,
  OrchestrationSnapshot,
  SubTaskExecutionStatus,
} from './orchestration';

/* 房间主题事件类型 */
export type RoomTopicEventType =
  | 'message.created'
  | 'message.updated'
  | 'stream.delta'
  | 'stream.final'
  | 'stream.error'
  | 'task.status_changed'
  | 'orchestration.snapshot'
  | 'human.decision_requested'
  | 'notification.created';

/* 房间主题事件来源 */
export type RoomTopicEventSource = 'user' | 'agent' | 'system' | 'manager' | 'gateway';

/* 房间主题事件基础结构 */
export interface RoomTopicEventBase<TPayload> {
  /* 事件ID */
  id: string;
  /* 房间ID */
  roomId: string;
  /* 事件类型 */
  type: RoomTopicEventType;
  /* 事件来源 */
  source: RoomTopicEventSource;
  /* 递增序号 */
  sequence: number;
  /* 状态版本 */
  revision: number;
  /* 事件创建时间 */
  createdAt: number;
  /* 事件负载 */
  payload: TPayload;
}

/* 消息创建事件负载 */
export interface MessageCreatedPayload {
  /* 群聊消息 */
  message: GroupMessage;
}

/* 消息更新事件负载 */
export interface MessageUpdatedPayload {
  /* 消息ID */
  messageId: string;
  /* 消息更新字段 */
  updates: Partial<GroupMessage>;
}

/* 流式增量事件负载 */
export interface StreamDeltaPayload {
  /* Agent ID */
  agentId: string;
  /* 增量类型 */
  deltaType: string;
  /* 增量文本 */
  text: string;
  /* 原始事件ID */
  eventId: string | null;
}

/* 流式完成事件负载 */
export interface StreamFinalPayload {
  /* Agent ID */
  agentId: string;
  /* 运行ID */
  runId: string | null;
  /* Agent名称 */
  senderName: string | null;
  /* 角色ID */
  roleId: string | null;
}

/* 流式错误事件负载 */
export interface StreamErrorPayload {
  /* Agent ID */
  agentId: string;
  /* 错误信息 */
  error: string;
}

/* 任务状态变化事件负载 */
export interface TaskStatusChangedPayload {
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string | null;
  /* 变更前状态 */
  previousStatus: SubTaskExecutionStatus | null;
  /* 变更后状态 */
  nextStatus: SubTaskExecutionStatus;
}

/* 编排快照事件负载 */
export interface OrchestrationSnapshotPayload {
  /* 编排快照 */
  snapshot: OrchestrationSnapshot;
}

/* 人工决策请求事件负载 */
export interface HumanDecisionRequestedPayload {
  /* 人工决策点 */
  decisionPoint: HumanDecisionPoint;
}

/* 通知事件负载 */
export interface NotificationCreatedPayload {
  /* 通知ID */
  notificationId: string;
  /* 通知标题 */
  title: string;
  /* 通知内容 */
  content: string;
  /* 通知级别 */
  level: 'info' | 'warning' | 'error' | 'success';
}

/* 房间主题事件联合类型 */
export type RoomTopicEvent =
  | RoomTopicEventBase<MessageCreatedPayload>
  | RoomTopicEventBase<MessageUpdatedPayload>
  | RoomTopicEventBase<StreamDeltaPayload>
  | RoomTopicEventBase<StreamFinalPayload>
  | RoomTopicEventBase<StreamErrorPayload>
  | RoomTopicEventBase<TaskStatusChangedPayload>
  | RoomTopicEventBase<OrchestrationSnapshotPayload>
  | RoomTopicEventBase<HumanDecisionRequestedPayload>
  | RoomTopicEventBase<NotificationCreatedPayload>;

/* 房间主题状态 */
export interface RoomTopicState {
  /* 房间ID */
  roomId: string;
  /* 当前序号 */
  sequence: number;
  /* 当前版本 */
  revision: number;
  /* 最近事件列表 */
  recentEvents: RoomTopicEvent[];
  /* 最后更新时间 */
  updatedAt: number;
}
