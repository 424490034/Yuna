/**
 * 下载队列卡片的字段与任务行组件。
 */

/** 下载任务视图 */
export interface DownloadsTask {
  /** 任务标识 */
  id: string;
  /** 来源 URL */
  url: string;
  /** 目标文件路径 */
  destPath: string;
  /** 任务状态 */
  status: string;
  /** 已接收字节数 */
  receivedBytes: number;
  /** 总字节数，未知为 null */
  totalBytes: number | null;
  /** 任务错误说明 */
  error?: string | null;
  /** 是否断点续传 */
  resumed?: boolean;
  /** 后端失败结构 */
  failure?: { code?: string; message?: string } | null;
}

/** 字段参数 */
export interface DownloadsFieldProps {
  /** 字段标识 */
  id: string;
  /** 字段标签 */
  label: string;
  /** 字段值 */
  value: string | number;
  /** 输入类型 */
  type?: 'text' | 'number';
  /** 变更回调 */
  onChange: (value: string) => void;
}

/** 任务行参数 */
export interface DownloadsTaskItemProps {
  /** 任务视图 */
  task: DownloadsTask;
  /** 是否禁用操作 */
  loading: boolean;
  /** 取消回调，缺省表示历史任务 */
  onCancel?: (id: string) => void;
}

/** 读取任务错误说明 */
export function readTaskError(task: DownloadsTask): string {
  if (task.error) {
    return task.error;
  }
  return task.failure?.message ?? '';
}

/** 格式化任务字节进度 */
export function formatTaskBytes(task: DownloadsTask): string {
  /** 总字节数文案 */
  const total = task.totalBytes === null ? '未知' : String(task.totalBytes);
  return `已接收 ${task.receivedBytes} / ${total} 字节`;
}

/** 渲染通用输入字段 */
export function DownloadsField({ id, label, value, type = 'text', onChange }: DownloadsFieldProps) {
  return (
    <div className="ref-settings-field">
      <label className="ref-settings-git-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="ref-settings-a-input-full"
        aria-label={label}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** 渲染单个下载任务 */
export function DownloadsTaskItem({ task, loading, onCancel }: DownloadsTaskItemProps) {
  /** 任务错误说明 */
  const taskError = readTaskError(task);
  return (
    <div className="ref-settings-field">
      <div className="ref-settings-field-row">
        <span className="ref-settings-git-label">{task.id}</span>
        <span className="ref-settings-field-hint">{task.status}</span>
      </div>
      <p className="ref-settings-field-hint">{task.url}</p>
      <p className="ref-settings-field-hint">{task.destPath}</p>
      <p className="ref-settings-field-hint">{formatTaskBytes(task)}</p>
      {task.resumed ? <p className="ref-settings-field-hint">断点续传</p> : null}
      {taskError ? <p className="ref-settings-field-hint">{taskError}</p> : null}
      {onCancel ? (
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={loading}
          onClick={() => onCancel(task.id)}
        >
          取消
        </button>
      ) : null}
    </div>
  );
}
