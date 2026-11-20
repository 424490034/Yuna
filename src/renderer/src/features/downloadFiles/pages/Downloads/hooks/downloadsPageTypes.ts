import type { BtStorageMode } from '../components/BtStorageDialog';
import type { DownloadTaskView } from '../types';
import type { TaskActionResultItem } from '../utils/taskActionFeedback';

/** 确认操作类型 */
export type ConfirmRequest =
  | { kind: 'remove'; task: DownloadTaskView }
  | { kind: 'remove-files'; task: DownloadTaskView }
  | { kind: 'redownload'; task: DownloadTaskView; existingPaths: string[] }
  | { kind: 'batch-remove'; gids: string[] }
  | { kind: 'batch-remove-files'; gids: string[] }
  | { kind: 'batch-redownload'; gids: string[]; existingPaths: string[] }
  | { kind: 'stop-seeding'; gids: string[] }
  | { kind: 'purge' };

/** 批量操作结果 */
export interface BatchResultState {
  /** 标题 */
  title: string;
  /** 逐项结果 */
  items: TaskActionResultItem[];
}

/** BT 存储操作请求 */
export interface BtStorageRequest {
  /** 目标任务 */
  task: DownloadTaskView;
  /** 操作模式 */
  mode: BtStorageMode;
}

/** 移除任务确认信息 */
export interface RemoveRequestState {
  /** 待移除任务 */
  tasks: DownloadTaskView[];
  /** 默认是否删除文件 */
  defaultDeleteFiles: boolean;
  /** 是否为批量操作 */
  batch: boolean;
}

/** 页面消息提示接口 */
export interface DownloadsMessageApi {
  /** 成功提示 */
  success: (text: string) => void;
  /** 错误提示 */
  error: (text: string) => void;
  /** 警告提示 */
  warning: (text: string) => void;
  /** 普通提示 */
  info: (text: string) => void;
}
