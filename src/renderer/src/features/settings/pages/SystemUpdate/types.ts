/** 自动更新阶段 */
export type AutoUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

/** 可用版本信息 */
export interface AutoUpdateInfo {
  /** 远端版本号 */
  version: string;
  /** 发布日期 */
  releaseDate?: string;
  /** 发布说明 */
  releaseNotes?: string;
}

/** 下载进度 */
export interface AutoUpdateProgress {
  /** 完成百分比 */
  percent: number;
  /** 每秒字节数 */
  bytesPerSecond: number;
  /** 总字节数 */
  total: number;
  /** 已传输字节数 */
  transferred: number;
}

/** 自动更新状态（与 IDE 自动更新面板同一契约） */
export type AutoUpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; info: AutoUpdateInfo }
  | { state: 'not-available'; reason?: 'unsupported' }
  | { state: 'downloading'; progress: AutoUpdateProgress }
  | { state: 'paused'; progress: AutoUpdateProgress }
  | {
      state: 'downloaded';
      platform?: string;
      isSigned?: boolean;
      downloadPath?: string;
    }
  | { state: 'error'; message: string };

/** 自动更新 RPC 统一响应 */
export interface AutoUpdateRpcResponse {
  /** 请求是否成功 */
  ok?: boolean;
  /** 失败原因 */
  error?: string;
  /** 状态阶段 */
  state?: string;
  /** 不支持更新的原因 */
  reason?: string;
  /** 可用版本信息 */
  info?: Partial<AutoUpdateInfo>;
  /** 下载进度 */
  progress?: Partial<AutoUpdateProgress>;
  /** 下载文件平台 */
  platform?: string;
  /** 下载文件是否签名 */
  isSigned?: boolean;
  /** 下载文件路径 */
  downloadPath?: string;
  /** 错误说明 */
  message?: string;
}

/** 自动更新开关字段 */
export type AutoUpdateSettingField = 'enabled' | 'allowDifferential';

/** 自动更新偏好 */
export interface AutoUpdateSettings {
  /** 是否允许自动检查更新（打开开关时立即检查一次，之后每次启动检查一次） */
  enabled: boolean;
  /** 允许差分下载 */
  allowDifferential: boolean;
}

/** IDE 设置 RPC 响应 */
export interface AutoUpdateSettingsRpcResponse {
  /** 请求是否成功 */
  ok?: boolean;
  /** 失败原因 */
  error?: string;
  /** 已保存的设置快照 */
  settings?: {
    /** 自动更新域 */
    autoUpdate?: Partial<AutoUpdateSettings>;
  } | null;
}

/** 应用版本 RPC 响应 */
export interface AppVersionRpcResponse {
  /** 请求是否成功 */
  ok?: boolean;
  /** 当前应用版本 */
  version?: string;
  /** 失败原因 */
  error?: string;
}

/** 系统更新状态与操作控制器 */
export interface UpdateFeedController {
  /** 当前应用版本 */
  version: string;
  /** 更新状态 */
  status: AutoUpdateStatus;
  /** 是否正在检查更新 */
  checking: boolean;
  /** 是否正在发起下载 */
  downloading: boolean;
  /** 是否正在安装并重启 */
  installing: boolean;
  /** 重启确认弹窗是否打开 */
  confirmOpen: boolean;
  /** 手动检查更新 */
  onCheck: () => void;
  /** 下载可用更新 */
  onDownload: () => void;
  /** 打开重启确认弹窗 */
  onRequestInstall: () => void;
  /** 关闭重启确认弹窗 */
  onCancelInstall: () => void;
  /** 确认安装更新并重启 */
  onConfirmInstall: () => void;
}
