/** 会话归档活动与交互状态类型。 */

/** 一条可展示的归档活动项。 */
export interface SessionArchiveActivityItem {
  /** 活动项身份。 */
  readonly id: string;
  /** 展示名称；缺省回落 id。 */
  readonly label?: string;
}

/** 一类未结束的归档活动。 */
export interface SessionArchiveActivity {
  /** 活动族：turn/subagent/job/schedule 或提供方自定义值。 */
  readonly kind: string;
  /** 该族内的具体工作项；turn 等整族活动可以省略。 */
  readonly items?: readonly SessionArchiveActivityItem[];
}

/** 待确认的运行中归档请求。 */
export interface SessionArchiveConfirmRequest {
  /** 被归档的会话 id。 */
  readonly sessionId: string;
  /** 展示标题。 */
  readonly title: string;
  /** 将被停止的工作。 */
  readonly activity: readonly SessionArchiveActivity[];
}

/** 归档反馈类型。 */
export type SessionArchiveNoticeKind =
  | 'archived'
  | 'stoppedArchived'
  | 'bulkArchived'
  | 'bulkActive'
  | 'archivedNotOpenable'
  | 'failed';

/** 当前显示的归档反馈状态。 */
export interface SessionArchiveNoticeState {
  /** 每次提示递增的键，用于让组件重置计时。 */
  readonly key: number;
  /** 提示类别。 */
  readonly kind: SessionArchiveNoticeKind;
  /** 单条提示对应的会话 id。 */
  readonly sessionId?: string;
  /** 单条提示对应的会话标题。 */
  readonly title?: string;
  /** 批量提示中的会话数量。 */
  readonly count?: number;
}
