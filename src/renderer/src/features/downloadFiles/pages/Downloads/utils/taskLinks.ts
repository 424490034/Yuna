import { t } from '../../../i18n';
import {
  classifyAria2TaskError,
  sanitizeErrorDetail,
} from '../../../../../../../shared/download/taskErrorDiagnosis';
import type { Aria2TaskErrorDiagnosis } from '../../../../../../../shared/download/taskErrorDiagnosis';

/** 链接来源 */
export interface TaskLinkSources {
  /** 任务主链接列表 */
  taskUris?: Array<string | null | undefined>;
  /** 任务文件链接列表 */
  fileUris?: Array<string | null | undefined>;
  /** BT 磁力链接 */
  magnet?: string | null;
}

/** 错误报告输入 */
export interface TaskErrorReportInput {
  /** 任务名称 */
  name: string;
  /** 错误信息 */
  errorMessage?: string;
  /** 任务错误码 */
  errorCode?: string;
  /** 错误分类与修复建议 */
  errorDiagnosis?: Aria2TaskErrorDiagnosis;
}

/** 错误报告解析结果 */
export interface TaskErrorReportResult {
  /** 可用报告文本 */
  text: string;
  /** 无报告时的提示 */
  error: string;
}

/**
 * 合并任务主链接、文件链接与磁力链接
 * 去重并过滤空值，保持首次出现的顺序
 * @param sources 链接来源
 * @returns 去重后的链接列表
 */
export const mergeTaskLinks = (sources: TaskLinkSources): string[] => {
  const candidates = [
    ...(sources.taskUris ?? []),
    ...(sources.fileUris ?? []),
    sources.magnet ?? '',
  ];
  const unique = new Map<string, string>();
  for (const candidate of candidates) {
    const link = typeof candidate === 'string' ? candidate.trim() : '';
    if (link.length > 0 && !unique.has(link)) {
      unique.set(link, link);
    }
  }
  return [...unique.values()];
};

/**
 * 构造结构化错误报告
 * 无错误时返回 null，由调用方展示提示
 * @param task 任务错误信息
 * @returns 错误报告文本或 null
 */
export const buildTaskErrorReport = (
  task: TaskErrorReportInput,
): string | null => {
  const errorCode = task.errorCode ?? '';
  const hasErrorCode = errorCode.length > 0 && errorCode !== '0';
  const hasErrorMessage = Boolean(task.errorMessage?.trim());
  if (!task.errorDiagnosis && !hasErrorCode && !hasErrorMessage) {
    return null;
  }

  // 缺少诊断结果时复用统一分类器补全
  const diagnosis =
    task.errorDiagnosis ??
    classifyAria2TaskError({
      errorCode,
      errorMessage: task.errorMessage,
    });
  const rawError = sanitizeErrorDetail(task.errorMessage ?? '');
  const httpStatus =
    diagnosis.httpStatus === null ? '—' : `${diagnosis.httpStatus}`;
  const aria2ErrorCode =
    diagnosis.aria2ErrorCode !== null
      ? `${diagnosis.aria2ErrorCode}`
      : hasErrorCode
        ? errorCode
        : '—';

  return [
    `${t("Task name")}: ${task.name}`,
    `${t("Error category")}: ${diagnosis.title}`,
    `${t("Error reason")}: ${diagnosis.reason}`,
    `${t("Fix suggestion")}: ${diagnosis.suggestion}`,
    `${t("Technical details")}: ${diagnosis.technicalDetail || '—'}`,
    `${t("HTTP status")}: ${httpStatus}`,
    `${t("aria2 error code")}: ${aria2ErrorCode}`,
    `${t("Raw error")}: ${rawError || '—'}`,
  ].join('\n');
};

/**
 * 解析错误报告复制结果
 * @param task 任务错误信息
 * @returns 可复制文本与无错误提示
 */
export const resolveTaskErrorReport = (
  task: TaskErrorReportInput,
): TaskErrorReportResult => {
  const text = buildTaskErrorReport(task);
  if (text) {
    return { text, error: '' };
  }
  return { text: '', error: t("No error information") };
};
