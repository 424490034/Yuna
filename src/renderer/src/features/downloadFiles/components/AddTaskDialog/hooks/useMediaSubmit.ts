import { useCallback, useRef, useState } from 'react';
import { t } from '../../../i18n';
import { useCreateMediaDownload } from '../../../../../apis/aria2/media';
import { resolveMediaKindFromUrl } from '../mediaUrl';
import type {
  LinkRequestOptions,
  LinkSubmissionResult,
} from '../submission';

/** 媒体提交选项 */
export interface MediaSubmitOptions extends LinkRequestOptions {
  /** 建议文件名 */
  filename?: string;
}

/** 媒体提交行 */
export interface MediaSubmitLine {
  /** 行号 */
  line: number;
  /** 清单地址 */
  url: string;
}

/** 媒体提交结果 */
export interface UseMediaSubmitResult {
  /** 是否正在提交 */
  submitting: boolean;
  /**
   * 逐行创建媒体任务
   * @param lines 待提交的媒体行
   * @param options 提交选项
   * @returns 逐行结果
   */
  submitMedia: (
    lines: readonly MediaSubmitLine[],
    options: MediaSubmitOptions,
  ) => Promise<LinkSubmissionResult[]>;
}

/**
 * 从整体错误中读取可展示文本
 * @param error 未知错误
 * @returns 错误文本
 */
const readMediaError = (error: unknown): string => {
  const record = error as {
    response?: { data?: { message?: unknown } };
    message?: unknown;
  };
  const raw = record?.response?.data?.message ?? record?.message;
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text || t('Failed to create media task');
};

/**
 * 构建媒体请求头
 * @param options 提交选项
 * @returns 请求头
 */
const buildMediaHeaders = (
  options: MediaSubmitOptions,
): Record<string, string> | undefined => {
  const headers: Record<string, string> = {};
  for (const raw of options.headers ?? []) {
    const separator = raw.indexOf(':');
    if (separator <= 0) {
      continue;
    }
    const name = raw.slice(0, separator).trim();
    const value = raw.slice(separator + 1).trim();
    if (name && value) {
      headers[name] = value;
    }
  }
  if (options.cookie) {
    headers.cookie = options.cookie;
  }
  if (options.authorization) {
    headers.authorization = options.authorization;
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
};

/**
 * 应用内媒体下载提交
 * @returns 提交状态与提交函数
 */
export const useMediaSubmit = (): UseMediaSubmitResult => {
  const [submitting, setSubmitting] = useState(false);
  // 提交互斥，避免重复点击重复创建
  const busyRef = useRef(false);
  const [, createMedia] = useCreateMediaDownload();

  /** 逐行创建媒体任务 */
  const submitMedia = useCallback(
    async (
      lines: readonly MediaSubmitLine[],
      options: MediaSubmitOptions,
    ): Promise<LinkSubmissionResult[]> => {
      if (lines.length === 0) {
        return [];
      }
      if (busyRef.current) {
        return [];
      }
      busyRef.current = true;
      setSubmitting(true);
      try {
        const dir = options.dir?.trim() ?? '';
        const headers = buildMediaHeaders(options);
        const results: LinkSubmissionResult[] = [];
        for (const item of lines) {
          const kind = resolveMediaKindFromUrl(item.url);
          if (!kind) {
            results.push({
              line: item.line,
              url: item.url,
              ok: false,
              error: t('Unsupported media link'),
            });
            continue;
          }
          if (!dir) {
            results.push({
              line: item.line,
              url: item.url,
              ok: false,
              error: t('Select a save directory for media downloads'),
            });
            continue;
          }
          try {
            const response = await createMedia({
              data: {
                url: item.url,
                dir,
                kind,
                filename: options.filename,
                referrer: options.referer,
                userAgent: options.userAgent,
                headers,
              },
            });
            const task = response.data?.task;
            results.push({
              line: item.line,
              url: item.url,
              ok: Boolean(task),
              error: task ? '' : t('Failed to create media task'),
            });
          } catch (error) {
            results.push({
              line: item.line,
              url: item.url,
              ok: false,
              error: readMediaError(error),
            });
          }
        }
        return results;
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [createMedia],
  );

  return { submitting, submitMedia };
};
