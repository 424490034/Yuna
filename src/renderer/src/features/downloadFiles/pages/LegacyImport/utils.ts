import { localized, t } from '../../i18n';
import type {
  LegacyItemType,
  LegacyReason,
  LegacyRunStage,
} from './types';

/** 预检原因文案 */
export const REASON_LABELS: Record<LegacyReason, string> = localized({
  'fresh-download-required': "Re-download required",
  'verification-required': "Existing files need verification",
  'progress-retained': "Existing progress will be kept",
  'activation-unavailable': "In-place activation unavailable",
  'metadata-required': "Torrent metadata required",
  'selection-required': "File selection required",
  'request-settings-required': "Request settings will be reused",
  'mirrors-unsupported': "Multiple mirrors are incompatible with request settings",
  'unsupported-options': "Some options were ignored",
  'invalid-record': "Invalid record",
  'unsafe-path': "Unsafe path",
  'already-imported': "Imported",
  'deleted-import': "Deleted after import",
  'path-conflict': "Target path conflict",
  'changed-source': "The source changed",
  'not-selected': "Not selected",
  stopped: "Stopped",
  'commit-failed': "Import failed",
});

/** 阻塞性原因 */
const BLOCKING_REASONS = new Set<LegacyReason>([
  'metadata-required',
  'mirrors-unsupported',
  'invalid-record',
  'unsafe-path',
  'activation-unavailable',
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
export const TYPE_LABELS: Record<LegacyItemType, string> = localized({
  http: "HTTP task",
  bt: "BT task",
  magnet: "Magnet task",
  unknown: "Unknown task",
});

/** 任务类型顺序 */
export const TYPE_ORDER: LegacyItemType[] = [
  'http',
  'bt',
  'magnet',
  'unknown',
];

/** 运行阶段文案 */
export const STAGE_LABELS: Record<LegacyRunStage, string> = localized({
  'backing-up': "Backing up legacy data",
  committing: "Importing tasks",
  completed: "Import completed",
  cancelled: "Cancelled",
  failed: "Import interrupted",
});

/** 结果文案 */
export const OUTCOME_LABELS: Record<
  'imported' | 'skipped' | 'failed' | 'unprocessed',
  string
> = localized({
  imported: "Imported",
  skipped: "Skipped",
  failed: "Failed",
  unprocessed: "Unprocessed",
});

/**
 * 计算导入进度百分比
 * @param processed 已处理
 * @param total 总数
 * @returns 百分比
 */
export const progressPercent = (processed: number, total: number): number =>
  total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

/** 后端错误码文案 */
const ERROR_LABELS: Record<string, string> = localized({
  'legacyImport.invalidSource': "No complete legacy data files found",
  'legacyImport.unsafeSource': "The source contains unsafe files or links",
  'legacyImport.changedSource': "The source changed during scanning",
  'legacyImport.tooLarge': "Legacy data exceeds the size limit",
  'legacyImport.errors.invalidPayload': "Invalid request parameters",
  'legacyImport.errors.tooManySources': "Too many sources",
  'legacyImport.errors.sourceNotAuthorized': "Please choose the source again",
  'legacyImport.errors.busy': "A migration is already in progress",
  'legacyImport.errors.expiredPreview': "The preflight expired; please scan again",
  'legacyImport.errors.invalidSelection': "Invalid selected entry",
  'legacyImport.errors.running': "The legacy app is still running; close it first",
  'legacyImport.errors.changedSource': "The source changed; please scan again",
  'legacyImport.errors.pathConflict': "The target path conflicts with an existing file",
  'legacyImport.errors.unsafePath': "The target path is unsafe",
  'legacyImport.errors.unsafeBackup': "The backup directory is unsafe",
  'legacyImport.errors.unknownRun': "Migration record not found",
  'legacyImport.errors.unknownTask': "Import task not found",
  'legacyImport.errors.invalidTask': "The task is no longer valid",
  'legacyImport.errors.engineUnavailable': "Download engine not ready",
  'legacyImport.errors.metadataMissing': "Missing torrent metadata",
  'legacyImport.errors.failed': "Detection failed",
});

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
  return t("Operation failed; please try again");
};
