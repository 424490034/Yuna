import type {
  LegacyItemType,
  LegacyReason,
  LegacyRunStage,
} from './types';

/** 预检原因文案 */
export const REASON_LABELS: Record<LegacyReason, string> = {
  'fresh-download-required': '需重新下载',
  'verification-required': '需校验已有文件',
  'metadata-required': '需提供种子元数据',
  'selection-required': '需选择文件',
  'request-settings-required': '将沿用请求设置',
  'mirrors-unsupported': '多镜像与请求设置不兼容',
  'unsupported-options': '部分选项已忽略',
  'invalid-record': '记录无效',
  'unsafe-path': '路径不安全',
  'already-imported': '已导入',
  'deleted-import': '导入后被删除',
  'path-conflict': '目标路径冲突',
  'changed-source': '来源已变化',
  'not-selected': '未选择',
  stopped: '已停止',
  'commit-failed': '导入失败',
};

/** 阻塞性原因 */
const BLOCKING_REASONS = new Set<LegacyReason>([
  'metadata-required',
  'mirrors-unsupported',
  'invalid-record',
  'unsafe-path',
  'already-imported',
  'deleted-import',
  'path-conflict',
  'changed-source',
]);

/**
 * 判断原因是否阻塞选择
 * @param reason 原因
 * @returns 是否阻塞
 */
export const isBlockingReason = (reason: LegacyReason): boolean =>
  BLOCKING_REASONS.has(reason);

/** 任务类型文案 */
export const TYPE_LABELS: Record<LegacyItemType, string> = {
  http: 'HTTP 任务',
  bt: 'BT 任务',
  magnet: '磁力任务',
  unknown: '未知任务',
};

/** 任务类型顺序 */
export const TYPE_ORDER: LegacyItemType[] = [
  'http',
  'bt',
  'magnet',
  'unknown',
];

/** 运行阶段文案 */
export const STAGE_LABELS: Record<LegacyRunStage, string> = {
  'backing-up': '正在备份旧数据',
  committing: '正在导入任务',
  completed: '导入完成',
  cancelled: '已取消',
  failed: '导入中断',
};

/** 结果文案 */
export const OUTCOME_LABELS: Record<
  'imported' | 'skipped' | 'failed' | 'unprocessed',
  string
> = {
  imported: '已导入',
  skipped: '已跳过',
  failed: '失败',
  unprocessed: '未处理',
};

/**
 * 计算导入进度百分比
 * @param processed 已处理
 * @param total 总数
 * @returns 百分比
 */
export const progressPercent = (processed: number, total: number): number =>
  total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

/** 后端错误码文案 */
const ERROR_LABELS: Record<string, string> = {
  'legacyImport.invalidSource': '未找到完整的旧版数据文件',
  'legacyImport.unsafeSource': '来源包含不安全文件或链接',
  'legacyImport.changedSource': '来源在扫描期间发生变化',
  'legacyImport.tooLarge': '旧版数据超过大小限制',
  'legacyImport.errors.invalidPayload': '请求参数无效',
  'legacyImport.errors.tooManySources': '来源数量超过限制',
  'legacyImport.errors.sourceNotAuthorized': '请重新选择来源',
  'legacyImport.errors.busy': '已有迁移操作正在进行',
  'legacyImport.errors.expiredPreview': '预检已过期，请重新扫描',
  'legacyImport.errors.invalidSelection': '选中条目无效',
  'legacyImport.errors.running': '旧版应用仍在运行，请先关闭',
  'legacyImport.errors.changedSource': '来源已变化，请重新扫描',
  'legacyImport.errors.pathConflict': '目标路径存在冲突',
  'legacyImport.errors.unsafePath': '目标路径不安全',
  'legacyImport.errors.unsafeBackup': '备份目录不安全',
  'legacyImport.errors.unknownRun': '未找到迁移记录',
  'legacyImport.errors.unknownTask': '未找到导入任务',
  'legacyImport.errors.invalidTask': '任务已失效',
  'legacyImport.errors.engineUnavailable': '下载引擎未就绪',
  'legacyImport.errors.metadataMissing': '缺少种子元数据',
  'legacyImport.errors.failed': '识别失败',
};

/**
 * 格式化后端错误文本
 * @param value 原始错误文本
 * @returns 展示文本
 */
export const formatLegacyError = (value: string): string =>
  ERROR_LABELS[value] ?? value;

/**
 * 从异常中提取可展示文本
 * @param error 异常
 * @returns 文本
 */
export const readErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (error && typeof error === 'object') {
    const record = error as { message?: unknown; response?: { data?: unknown } };
    const responseData = record.response?.data;
    if (responseData && typeof responseData === 'object') {
      const message = (responseData as { message?: unknown }).message;
      if (typeof message === 'string' && message) {
        return message;
      }
    }
    if (typeof record.message === 'string' && record.message) {
      return record.message;
    }
  }
  return '操作失败，请重试';
};
