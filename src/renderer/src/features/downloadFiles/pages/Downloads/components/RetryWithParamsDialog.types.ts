import type { TaskRequestPrefill } from '../../../../../apis/aria2/query';
import type { ReAddTaskOverrides } from '../../../../../apis/aria2/task';
import type { DownloadTaskView } from '../types';

/** 重试参数对话框属性 */
export interface RetryWithParamsDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 待处理任务列表 */
  tasks: DownloadTaskView[];
  /** 起始索引 */
  initialIndex?: number;
  /** 加载任务预填参数 */
  loadPrefill: (gid: string) => Promise<TaskRequestPrefill>;
  /** 执行带参数重试 */
  retry: (
    gid: string,
    overrides: ReAddTaskOverrides,
  ) => Promise<unknown>;
  /** 执行重试后刷新回调 */
  onRetried: () => void;
  /** 关闭回调 */
  onClose: () => void;
}
