import { t } from '../../../i18n';
import { useCallback, useRef, useState } from 'react';
import type { FormInstance } from 'antd';
import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import { useAddUriTask } from '../../../../../apis/aria2/task';
import { useMessage } from '../../../../../hooks/useMessage';
import { interpretContainer } from '../inputParsers';
import { resolveMediaKindFromUrl } from '../mediaUrl';
import { useMediaSubmit } from './useMediaSubmit';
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
import {
  findLinkConflictCandidates,
  toLinkConflict,
} from '../duplicates';
import type {
  ConflictAction,
  DuplicateConflict,
  LinkConflictCandidate,
} from '../duplicates';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** 链接提交参数 */
export interface UseLinksSubmitParams {
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
  /** 地址归属映射 */
  uriOwners: ReadonlyMap<string, DownloadTaskView>;
  /** InfoHash 归属映射 */
  hashOwners: ReadonlyMap<string, DownloadTaskView>;
  /** 提交成功的回调 */
  onSubmitted: () => void;
}

/** 链接提交结果 */
export interface UseLinksSubmitResult {
  /** 是否正在提交 */
  submitting: boolean;
  /** 是否正在处理冲突 */
  resolving: boolean;
  /** 提交错误提示 */
  error: string;
  /** 当前冲突 */
  conflict: DuplicateConflict | null;
  /** 冲突序号 */
  conflictPosition: { index: number; total: number } | null;
  /** 提交链接 */
  submitLinks: () => Promise<boolean>;
  /** 处理冲突 */
  resolveConflict: (action: ConflictAction) => Promise<void>;
  /** 稍后处理，保留草稿 */
  dismissConflict: () => void;
}

/** 链接字段 */
type LinkField = 'urls' | 'extraUris';

/** 内部冲突状态 */
interface LinkConflictState {
  /** 结构化冲突 */
  conflict: DuplicateConflict;
  /** 对应提交请求 */
  request: LinkSubmissionRequest;
  /** 冲突所在字段 */
  field: LinkField;
  /** 触发冲突时的字段原文 */
  draft: string;
  /** 容器型输入替换后的链接 */
  replacement?: string;
}

/** 核心请求头 */
const CORE_HEADERS = new Set(['user-agent', 'referer', 'cookie', 'authorization']);

/**
 * 读取大小写不敏感的请求头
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
 * 从字段中移除指定行，字段已被改动时保留原文
 * @param form 表单实例
 * @param field 字段名
 * @param draft 冲突时原文
 * @param line 行号
 */
const removeLine = (
  form: FormInstance<AddTaskFormValues>,
  field: LinkField,
  draft: string,
  line: number,
): void => {
  const current = String(form.getFieldValue(field) ?? '');
  if (current !== draft) {
    return;
  }
  const next = current
    .split('\n')
    .filter((_, index) => index !== line)
    .join('\n');
  form.setFieldsValue({ [field]: next } as Partial<AddTaskFormValues>);
};

/**
 * 链接提交
 * @param params 提交参数
 * @returns 提交状态与冲突处理
 */
export const useLinksSubmit = ({
  form,
  uriOwners,
  hashOwners,
  onSubmitted,
}: UseLinksSubmitParams): UseLinksSubmitResult => {
  const message = useMessage();
  const [submitting, setSubmitting] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState('');
  const [conflictState, setConflictState] = useState<LinkConflictState | null>(
    null,
  );
  const [conflictPosition, setConflictPosition] = useState<{
    index: number;
    total: number;
  } | null>(null);
  // 提交互斥，避免冲突处理与普通提交并发
  const busyRef = useRef(false);
  // 冲突进度，按首次检测的总数逐项推进
  const progressRef = useRef<{ total: number; resolved: number } | null>(null);
  const [, addUri] = useAddUriTask({ uris: [] });
  const mediaSubmit = useMediaSubmit();
  const submitMedia = mediaSubmit.submitMedia;

  /** 提交链接 */
  const submitLinks = useCallback(async (): Promise<boolean> => {
    if (busyRef.current) {
      return false;
    }
    busyRef.current = true;
    try {
      setError('');
      const values = form.getFieldsValue(true);
      const raw = values.urls ?? '';
      const container = interpretContainer(raw);
      if (container?.rejected) {
        const notice = container.userNotice?.message ?? t("Unable to parse input");
        setError(notice);
        message.error(notice);
        return false;
      }
      const interpretedUrls = container?.urls ?? [];
      const lines =
        container !== null
          ? analyzeDownloadInput(interpretedUrls.join('\n'))
          : analyzeDownloadInput(raw);
      const extraRaw = values.extraUris ?? '';
      const extraLines = analyzeDownloadInput(extraRaw);
      // 媒体清单走应用内媒体下载，其余链接保持 aria2 提交
      const mediaLines = lines.filter(
        (line) => line.valid && resolveMediaKindFromUrl(line.url) !== null,
      );
      const downloadLines = lines.filter(
        (line) => !(line.valid && resolveMediaKindFromUrl(line.url) !== null),
      );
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
        lines: downloadLines,
        activeUris: new Set(),
        filename: values.filename || container?.filename,
        options,
      });
      const extraPlan = buildLinkPlan({
        lines: extraLines,
        activeUris: new Set(),
        options,
      });

      const conflicts = [
        ...findLinkConflictCandidates(downloadLines, uriOwners, hashOwners).map(
          (candidate) => ({
            candidate,
            field: 'urls' as LinkField,
            draft: raw,
            replacement:
              container !== null
                ? interpretedUrls
                    .filter((url) => url !== candidate.line.url)
                    .join('\n')
                : undefined,
            request: plan.requests.find(
              (request) => request.line === candidate.line.line,
            ),
          }),
        ),
        ...findLinkConflictCandidates(extraLines, uriOwners, hashOwners).map(
          (candidate) => ({
            candidate,
            field: 'extraUris' as LinkField,
            draft: extraRaw,
            request: extraPlan.requests.find(
              (request) => request.line === candidate.line.line,
            ),
          }),
        ),
      ].filter(
        (
          item,
        ): item is {
          candidate: LinkConflictCandidate;
          field: LinkField;
          draft: string;
          replacement?: string;
          request: LinkSubmissionRequest;
        } => item.request !== undefined,
      );

      if (conflicts.length > 0) {
        const progress = progressRef.current ?? {
          total: conflicts.length,
          resolved: 0,
        };
        progressRef.current = progress;
        setConflictPosition({
          index: Math.min(progress.resolved + 1, progress.total),
          total: progress.total,
        });
        setConflictState({
          conflict: toLinkConflict(conflicts[0].candidate),
          request: conflicts[0].request,
          field: conflicts[0].field,
          draft: conflicts[0].draft,
          replacement: conflicts[0].replacement,
        });
        return false;
      }
      progressRef.current = null;
      setConflictPosition(null);

      const invalidCount =
        lines.filter((line) => !line.valid).length +
        extraLines.filter((line) => !line.valid).length;
      if (
        plan.requests.length + extraPlan.requests.length + mediaLines.length ===
        0
      ) {
        const notice =
          raw.trim() || extraRaw.trim()
            ? t("No valid download links")
            : t("Enter at least one download link");
        setError(notice);
        message.error(notice);
        return false;
      }
      if (invalidCount > 0) {
        message.warning(t("Skipped {0} invalid links; failed lines remain in the input", { "0": invalidCount }));
      }

      setSubmitting(true);
      /** 依次提交计划，防止合并为同一任务的镜像 URI */
      const runPlan = async (
        requests: LinkSubmissionRequest[],
      ): Promise<LinkSubmissionResult[]> => {
        const results: LinkSubmissionResult[] = [];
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
          } catch (requestError) {
            results.push({
              line: request.line,
              url: request.url,
              ok: false,
              error:
                (requestError as Error).message || t("Failed to create task"),
            });
          }
        }
        return results;
      };

      const summary = summarizeLinkSubmission(await runPlan(plan.requests));
      const extraSummary = summarizeLinkSubmission(
        await runPlan(extraPlan.requests),
      );
      const mediaSummary = summarizeLinkSubmission(
        await submitMedia(
          mediaLines.map((line) => ({ line: line.line, url: line.url })),
          {
            ...options,
            filename: values.filename || container?.filename,
          },
        ),
      );
      if (!container) {
        const current = form.getFieldValue('urls');
        if (current === raw) {
          form.setFieldsValue({
            urls: removeSubmittedLinkLines(raw, [
              ...summary.succeededLines,
              ...mediaSummary.succeededLines,
            ]),
          });
        }
      } else if (summary.failed === 0 && mediaSummary.failed === 0) {
        form.setFieldsValue({ urls: '' });
      }
      const currentExtra = String(form.getFieldValue('extraUris') ?? '');
      if (currentExtra === extraRaw) {
        form.setFieldsValue({
          extraUris: removeSubmittedLinkLines(
            extraRaw,
            extraSummary.succeededLines,
          ),
        });
      }

      const succeeded =
        summary.succeeded + extraSummary.succeeded + mediaSummary.succeeded;
      const failed =
        summary.failed +
        extraSummary.failed +
        mediaSummary.failed +
        invalidCount;
      const firstError =
        summary.firstError ||
        extraSummary.firstError ||
        mediaSummary.firstError ||
        (invalidCount > 0 ? t("Some links cannot be submitted") : '');
      if (succeeded > 0 && failed === 0) {
        message.success(t("Added {0} tasks", { "0": succeeded }));
      } else if (succeeded > 0) {
        setError(firstError);
        message.warning(
          t("Added {0} tasks with {1} failures: {2}", { "0": succeeded, "1": failed, "2": firstError }),
        );
      } else {
        setError(firstError || t("Failed to create task"));
        message.error(firstError || t("Failed to create task"));
      }
      // 存在失败行时保持对话框打开，便于修正后重试
      if (succeeded > 0 && failed === 0) {
        onSubmitted();
      }
      return succeeded > 0;
    } finally {
      setSubmitting(false);
      busyRef.current = false;
    }
  }, [
    addUri,
    form,
    hashOwners,
    message,
    onSubmitted,
    submitMedia,
    uriOwners,
  ]);

  /** 推进冲突进度 */
  const bumpProgress = useCallback(() => {
    const progress = progressRef.current;
    if (progress) {
      progressRef.current = {
        ...progress,
        resolved: progress.resolved + 1,
      };
    }
  }, []);

  /** 处理当前冲突 */
  const resolveConflict = useCallback(
    async (action: ConflictAction): Promise<void> => {
      const state = conflictState;
      if (!state || busyRef.current) {
        return;
      }
      if (action === 'use-existing' && !state.conflict.canUseExisting) {
        return;
      }
      busyRef.current = true;
      setResolving(true);
      setError('');
      let shouldContinue = false;
      /** 从表单中移除已解决的冲突项 */
      const applyResolution = (): void => {
        if (state.replacement !== undefined) {
          const current = String(form.getFieldValue(state.field) ?? '');
          if (current === state.draft) {
            form.setFieldsValue({
              [state.field]: state.replacement,
            } as Partial<AddTaskFormValues>);
          }
          return;
        }
        removeLine(form, state.field, state.draft, state.conflict.line ?? -1);
      };
      try {
        if (action === 'view-existing') {
          applyResolution();
          message.info(
            t("Opened the existing task: {0}", {
              "0": state.conflict.existingTaskName ?? state.conflict.name,
            }),
          );
        } else {
          const response = await addUri({
            data: {
              uris: state.request.uris,
              outs: state.request.outs,
              options: state.request.options,
              duplicatePolicy:
                action === 'use-existing' ? 'use-existing' : 'create-copy',
            },
          });
          const ok = Boolean(response.data && response.data.length > 0);
          if (!ok) {
            const notice = t("Failed to create task");
            setError(notice);
            message.error(notice);
            return;
          }
          applyResolution();
          message.success(
            action === 'use-existing'
              ? t("Using existing files: {0}", {
                  "0": state.conflict.existingTaskName ?? state.conflict.name,
                })
              : t("Created a separate copy: {0}", {
                  "0": state.conflict.existingTaskName ?? state.conflict.name,
                }),
          );
        }
        setConflictState(null);
        setConflictPosition(null);
        bumpProgress();
        const remaining = `${String(form.getFieldValue('urls') ?? '')}\n${String(form.getFieldValue('extraUris') ?? '')}`.trim();
        if (remaining) {
          shouldContinue = true;
        } else {
          onSubmitted();
        }
      } catch (resolutionError) {
        const notice =
          (resolutionError as Error).message || t("Failed to create task");
        setError(notice);
        message.error(notice);
      } finally {
        setResolving(false);
        busyRef.current = false;
      }
      if (shouldContinue) {
        await submitLinks();
      }
    },
    [
      addUri,
      bumpProgress,
      conflictState,
      form,
      message,
      onSubmitted,
      submitLinks,
    ],
  );

  /** 稍后处理当前冲突 */
  const dismissConflict = useCallback(() => {
    if (busyRef.current) {
      return;
    }
    setConflictState(null);
    setConflictPosition(null);
    setError('');
    progressRef.current = null;
  }, []);

  return {
    submitting: submitting || mediaSubmit.submitting,
    resolving,
    error,
    conflict: conflictState?.conflict ?? null,
    conflictPosition,
    submitLinks,
    resolveConflict,
    dismissConflict,
  };
};
