import type { Aria2NotificationRecord } from '../../../../../../main/utils/aria2/types/monitor';

/** 单条通知操作回调 */
export type NotificationItemHandler = (item: Aria2NotificationRecord) => void;

/** 通知行属性 */
export interface NotificationRowProps {
  /** 通知记录 */
  item: Aria2NotificationRecord;
  /** 当前时间戳 */
  now: number;
  /** 是否处理中 */
  busy: boolean;
  /** 任务是否已缺失 */
  missing: boolean;
  /** 打开通知 */
  onOpen: NotificationItemHandler;
  /** 删除通知 */
  onRemove: NotificationItemHandler;
}

/** 通知列表属性 */
export interface NotificationListProps {
  /** 通知记录 */
  items: Aria2NotificationRecord[];
  /** 当前时间戳 */
  now: number;
  /** 是否处理中 */
  busy: boolean;
  /** 任务缺失判断 */
  isTaskMissing: (item: Aria2NotificationRecord) => boolean;
  /** 打开通知 */
  onOpen: NotificationItemHandler;
  /** 删除通知 */
  onRemove: NotificationItemHandler;
}

/** 通知工具栏属性 */
export interface NotificationsToolbarProps {
  /** 是否仅显示未读 */
  onlyUnread: boolean;
  /** 未读数量 */
  unread: number;
  /** 通知总数 */
  total: number;
  /** 是否处理中 */
  busy: boolean;
  /** 切换仅未读 */
  onToggleUnread: () => void;
  /** 全部已读 */
  onMarkAll: () => void;
  /** 请求清空 */
  onRequestClear: () => void;
}

/** 通知底部统计属性 */
export interface NotificationsFooterProps {
  /** 未读数量 */
  unread: number;
  /** 通知总数 */
  total: number;
}

/** 刷新错误横幅属性 */
export interface NotificationErrorBannerProps {
  /** 错误详情 */
  message?: string;
  /** 是否重试中 */
  retrying: boolean;
  /** 重试加载 */
  onRetry: () => void;
}

/** 全页错误态属性 */
export interface NotificationErrorStateProps {
  /** 错误详情 */
  message?: string;
  /** 是否重试中 */
  retrying: boolean;
  /** 重试加载 */
  onRetry: () => void;
}

/** 清空确认框属性 */
export interface ClearNotificationsDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 通知数量 */
  count: number;
  /** 是否清空中 */
  loading: boolean;
  /** 清空失败信息 */
  error?: string;
  /** 确认清空 */
  onConfirm: () => void;
  /** 取消清空 */
  onCancel: () => void;
}

/** 通知内容属性 */
export interface NotificationsContentProps {
  /** 是否仅显示未读 */
  onlyUnread: boolean;
  /** 是否处理中 */
  busy: boolean;
  /** 是否清空中 */
  clearing: boolean;
  /** 清空确认框是否打开 */
  clearConfirmOpen: boolean;
  /** 清空失败信息 */
  clearError?: string;
  /** 是否重试中 */
  retrying: boolean;
  /** 通知记录 */
  items: Aria2NotificationRecord[];
  /** 未读数量 */
  unread: number;
  /** 是否首次加载 */
  loadPending: boolean;
  /** 查询错误 */
  hasError: boolean;
  /** 是否已有通知数据 */
  hasNotifications: boolean;
  /** 查询错误详情 */
  loadErrorText?: string;
  /** 任务缺失判断 */
  isTaskMissing: (item: Aria2NotificationRecord) => boolean;
  /** 切换仅未读 */
  onToggleUnread: () => void;
  /** 全部已读 */
  onMarkAll: () => void;
  /** 请求清空 */
  onRequestClear: () => void;
  /** 取消清空 */
  onCancelClear: () => void;
  /** 确认清空 */
  onConfirmClear: () => void;
  /** 重试加载 */
  onRetryLoad: () => void;
  /** 打开通知 */
  onOpen: NotificationItemHandler;
  /** 删除通知 */
  onRemove: NotificationItemHandler;
}
