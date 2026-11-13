import { t } from '../../../i18n';
import { useCallback, useState } from 'react';
import type { FormInstance } from 'antd';
import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import { useAddUriTask } from '../../../../../apis/aria2/task';
import { useMessage } from '../../../../../hooks/useMessage';
import { interpretContainer } from '../inputParsers';
import {
  buildLinkPlan,
  removeSubmittedLinkLines,
  summarizeLinkSubmission,
} from '../submission';
import type {
  LinkRequestOptions,
  LinkSubmissionRequest,
  LinkSubmissionResult,
} from '../submission';
import type { AddTaskFormValues } from '../types';
import { toLines } from '../utils';

/** 链接提交参数 */
export interface UseLinksSubmitParams {
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
  /** 队列中已有的地址 */
  activeUris: Set<string>;
  /** 提交成功后的回调 */
  onSubmitted: () => void;
}

/** 链接提交结果 */
export interface UseLinksSubmitResult {
  /** 是否正在提交 */
  submitting: boolean;
  /** 提交链接 */
  submitLinks: () => Promise<boolean>;
}

/** 核心请求头名称 */
const CORE_HEADERS = new Set(['user-agent', 'referer', 'cookie', 'authorization']);

/**
 * 提取不区分大小写的请求头
 * @param headers 请求头映射
 * @param name 请求头名称
 * @returns 请求头值
 */
const getHeader = (
  headers: Record<string, string>,
  name: string,
): string | undefined =>
  Object.entries(headers).find(
    ([key]) => key.toLowerCase() === name,
  )?.[1];

/**
 * 链接逐行提交
 * @param params 提交参数
 * @returns 提交状态与操作
 */
export const useLinksSubmit = ({
  form,
  activeUris,
  onSubmitted,
}: UseLinksSubmitParams): UseLinksSubmitResult => {
  const message = useMessage();
  const [submitting, setSubmitting] = useState(false);
  const [, addUri] = useAddUriTask({ uris: [] });

  /** 提交链接 */
  const submitLinks = useCallback(async (): Promise<boolean> => {
    const values = form.getFieldsValue(true);
    const raw = values.urls ?? '';
    const container = interpretContainer(raw);
    if (container?.rejected) {
      message.error(container.userNotice?.message ?? t("Unable to parse input"));
      return false;
    }
    const interpretedUrls = container?.urls ?? [];
    const lines =
      container !== null
        ? analyzeDownloadInput(interpretedUrls.join('\n'))
        : analyzeDownloadInput(raw);
    const containerHeaders = container?.headers ?? {};
    const genericHeaders = Object.entries(containerHeaders)
      .filter(([name]) => !CORE_HEADERS.has(name.toLowerCase()))
      .map(([name, value]) => `${name}: ${value}`);

    const options: LinkRequestOptions = {
      dir: values.dir,
      split: values.split,
      userAgent: values.userAgent || getHeader(containerHeaders, 'user-agent'),
      referer: values.referer || getHeader(containerHeaders, 'referer'),
      allProxy: values.allProxy || container?.proxy,
      cookie: values.cookie || getHeader(containerHeaders, 'cookie'),
      headers: [...toLines(values.headers), ...genericHeaders],
      authorization:
        values.authorization || getHeader(containerHeaders, 'authorization'),
    };
    const plan = buildLinkPlan({
      lines,
      activeUris,
      filename: values.filename || container?.filename,
      options,
    });
    // 附加链接同样按独立任务提交，不再并入同一条目的镜像地址
    const extraLines = analyzeDownloadInput(values.extraUris ?? '');
    const extraActive = new Set([
      ...activeUris,
      ...plan.requests.map((request) => request.url),
    ]);
    const extraPlan = buildLinkPlan({
      lines: extraLines,
      activeUris: extraActive,
      options,
    });
    const skipped =
      plan.skippedDuplicates.length + extraPlan.skippedDuplicates.length;
    const invalidCount =
      lines.filter((line) => !line.valid).length +
      extraLines.filter((line) => !line.valid).length;

    if (skipped > 0) {
      message.warning(t("Skipped {0} links already in the queue", { "0": skipped }));
    }
    if (plan.requests.length + extraPlan.requests.length === 0) {
      if (skipped === 0) {
        message.error(
          raw.trim() || (values.extraUris ?? '').trim()
            ? t("No valid download links")
            : t("Enter at least one download link"),
        );
      }
      return false;
    }
    if (invalidCount > 0) {
      message.warning(t("Skipped {0} invalid links; failed lines remain in the input", { "0": invalidCount }));
    }

    setSubmitting(true);
    /** 逐行提交单个计划 */
    const runPlan = async (
      requests: LinkSubmissionRequest[],
    ): Promise<LinkSubmissionResult[]> => {
      const results: LinkSubmissionResult[] = [];
      // 逐行创建独立任务，禁止合并为同一任务的镜像 URI
      for (const request of requests) {
        try {
          const response = await addUri({
            data: {
              uris: request.uris,
              outs: request.outs,
              options: request.options,
            },
          });
          const ok = Boolean(response.data && response.data.length > 0);
          results.push({
            line: request.line,
            url: request.url,
            ok,
            error: ok ? '' : t("Failed to create task"),
          });
        } catch (error) {
          results.push({
            line: request.line,
            url: request.url,
            ok: false,
            error: (error as Error).message || t("Failed to create task"),
          });
        }
      }
      return results;
    };

    try {
      const summary = summarizeLinkSubmission(await runPlan(plan.requests));
      const extraSummary = summarizeLinkSubmission(
        await runPlan(extraPlan.requests),
      );
      if (!container) {
        const current = form.getFieldValue('urls');
        if (current === raw) {
          form.setFieldsValue({
            urls: removeSubmittedLinkLines(raw, summary.succeededLines),
          });
        }
      } else if (summary.failed === 0) {
        form.setFieldsValue({ urls: '' });
      }
      const currentExtra = String(form.getFieldValue('extraUris') ?? '');
      if (currentExtra === (values.extraUris ?? '')) {
        form.setFieldsValue({
          extraUris: removeSubmittedLinkLines(
            values.extraUris ?? '',
            extraSummary.succeededLines,
          ),
        });
      }

      const succeeded = summary.succeeded + extraSummary.succeeded;
      const failed = summary.failed + extraSummary.failed + invalidCount;
      const firstError =
        summary.firstError ||
        extraSummary.firstError ||
        (invalidCount > 0 ? t("Some links cannot be submitted") : '');
      if (succeeded > 0 && failed === 0) {
        message.success(t("Added {0} tasks", { "0": succeeded }));
      } else if (succeeded > 0) {
        message.warning(
          t("Added {0} tasks with {1} failures: {2}", { "0": succeeded, "1": failed, "2": firstError }),
        );
      } else {
        message.error(firstError || t("Failed to create task"));
      }
      // 存在失败行或无效行时保持对话框打开，便于逐行修正
      if (succeeded > 0 && failed === 0) {
        onSubmitted();
      }
      return succeeded > 0;
    } finally {
      setSubmitting(false);
    }
  }, [activeUris, addUri, form, message, onSubmitted]);

  return { submitting, submitLinks };
};
