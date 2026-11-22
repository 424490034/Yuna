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
  applyPreflightOverrides,
  buildLinkPlan,
  summarizeLinkSubmission,
} from '../submission';
import type {
  LinkPreflightOverride,
  LinkRequestOptions,
  LinkSubmissionRequest,
  LinkSubmissionResult,
} from '../submission';
import type { AddTaskFormValues } from '../types';
import { toLines } from '../utils';
import { validateHeaderLine } from '../structuredLines';
import {
  findLinkConflictCandidates,
  toLinkConflict,
} from '../duplicates';
import type { ConflictAction, DuplicateConflict } from '../duplicates';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** 链接提交参数 */
export interface UseLinksSubmitParams {
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
  /** 地址归属映射 */
  uriOwners: ReadonlyMap<string, DownloadTaskView>;
  /** InfoHash 归属映射 */
  hashOwners: ReadonlyMap<string, DownloadTaskView>;
  /** 直链预检覆盖配置 */
  preflightOverrides?: ReadonlyMap<string, LinkPreflightOverride>;
  /** 提交成功的回调 */
  onSubmitted: () => void;
}

/** 空预检覆盖配置 */
const EMPTY_PREFLIGHT_OVERRIDES: ReadonlyMap<string, LinkPreflightOverride> =
  new Map();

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
  /** 是否为容器型输入 */
  container: boolean;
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
 * 生成用于比较的规范化地址键
 * @param url 原始地址
 * @returns 规范化地址
 */
const toUrlKey = (url: string): string => {
  const [analyzed] = analyzeDownloadInput(url);
  return analyzed?.url || url.trim();
};

/**
 * 收集成功请求对应的规范化地址
 * @param requests 提交请求
 * @param succeededLines 成功行号
 * @returns 成功地址集合
 */
const collectSucceededUrls = (
  requests: LinkSubmissionRequest[],
  succeededLines: number[],
): Set<string> => {
  const lines = new Set(succeededLines);
  return new Set(
    requests
      .filter((request) => lines.has(request.line))
      .map((request) => toUrlKey(request.url)),
  );
};

/**
 * 从多行文本中移除地址命中的行
 * @param text 原始文本
 * @param urls 待移除的规范化地址
 * @returns 剩余文本
 */
const removeLinesByUrls = (text: string, urls: Set<string>): string =>
  text
    .split('\n')
    .filter((line) => {
      const [analyzed] = analyzeDownloadInput(line.trim());
      return !analyzed || !urls.has(toUrlKey(analyzed.url));
    })
    .join('\n');

/**
 * 从字段中移除与指定地址相同的所有行，字段已被改动时保留原文
 * @param form 表单实例
 * @param field 字段名
 * @param draft 冲突时原文
 * @param url 冲突地址
 */
const removeUrlLines = (
  form: FormInstance<AddTaskFormValues>,
  field: LinkField,
  draft: string,
  url: string,
): void => {
  const current = String(form.getFieldValue(field) ?? '');
  if (current !== draft) {
    return;
  }
  const next = current
    .split('\n')
    .filter((text) => {
      const trimmed = text.trim();
      if (trimmed === url) {
        return false;
      }
      const [analyzed] = analyzeDownloadInput(trimmed);
      return analyzed?.url !== url;
    })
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
  preflightOverrides = EMPTY_PREFLIGHT_OVERRIDES,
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
  // 容器输入已解决的地址，保留容器原文以复用其请求参数
  const resolvedContainerRef = useRef<{
    /** 冲突时的容器原文 */
    draft: string;
    /** 已解决的地址 */
    urls: Set<string>;
  } | null>(null);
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
      // 容器原文已变更时丢弃此前的解决记录
      if (
        container !== null &&
        resolvedContainerRef.current !== null &&
        resolvedContainerRef.current.draft !== raw
      ) {
        resolvedContainerRef.current = null;
      }
      if (container?.rejected) {
        const notice = container.userNotice?.message ?? t("Unable to parse input");
        setError(notice);
        message.error(notice);
        return false;
      }
      const containerUrls = container?.urls ?? [];
      // 仅过滤本份容器原文下已解决的地址，其余地址继续复用容器参数
      const resolvedState = resolvedContainerRef.current;
      const resolvedUrls =
        resolvedState !== null && resolvedState.draft === raw
          ? resolvedState.urls
          : null;
      const pendingContainerUrls =
        container !== null
          ? containerUrls.filter((url) => !resolvedUrls?.has(toUrlKey(url)))
          : [];
      const extraRaw = values.extraUris ?? '';
      // 容器内地址全部解决且无附加链接时直接收尾
      if (
        container !== null &&
        containerUrls.length > 0 &&
        pendingContainerUrls.length === 0 &&
        extraRaw.trim() === ''
      ) {
        form.setFieldsValue({ urls: '' });
        resolvedContainerRef.current = null;
        onSubmitted();
        return false;
      }
      const lines =
        container !== null
          ? analyzeDownloadInput(pendingContainerUrls.join('\n'))
          : analyzeDownloadInput(raw);
      const extraLines = analyzeDownloadInput(extraRaw);
      // 媒体清单走应用内媒体下载，其余链接保持 aria2 提交
      const mediaLines = lines.filter(
        (line) => line.valid && resolveMediaKindFromUrl(line.url) !== null,
      );
      const downloadLines = lines.filter(
        (line) => !(line.valid && resolveMediaKindFromUrl(line.url) !== null),
      );
      // 预检选择跳过的地址不进入提交计划
      const effectiveDownloadLines = downloadLines.filter(
        (line) => !preflightOverrides.get(line.url)?.skip,
      );
      const headerLines = toLines(values.headers);
      if (headerLines.some((line) => validateHeaderLine(line) !== null)) {
        const notice = t('Header name is invalid; use Name: value');
        setError(notice);
        message.error(notice);
        return false;
      }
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
        headers: [...headerLines, ...genericHeaders],
        authorization:
          values.authorization || getHeader(containerHeaders, 'authorization'),
      };
      const basePlan = buildLinkPlan({
        lines: effectiveDownloadLines,
        activeUris: new Set(),
        filename: values.filename || container?.filename,
        options,
      });
      const plan = {
        ...basePlan,
        requests: applyPreflightOverrides(
          basePlan.requests,
          preflightOverrides,
        ),
      };
      const extraPlan = buildLinkPlan({
        lines: extraLines,
        activeUris: new Set(),
        options,
      });

      // 逐字段收集冲突候选，同一字段同一地址只保留一个
      const seenConflicts = new Set<string>();
      const conflicts = [
        ...findLinkConflictCandidates(
          effectiveDownloadLines,
          uriOwners,
          hashOwners,
        ).map(
          (candidate) => ({
            candidate,
            field: 'urls' as LinkField,
            draft: raw,
            container: container !== null,
          }),
        ),
        ...findLinkConflictCandidates(extraLines, uriOwners, hashOwners).map(
          (candidate) => ({
            candidate,
            field: 'extraUris' as LinkField,
            draft: extraRaw,
            container: false,
          }),
        ),
      ]
        .filter((item) => {
          const key = `${item.field}\n${item.candidate.line.url}`;
          if (seenConflicts.has(key)) {
            return false;
          }
          seenConflicts.add(key);
          return true;
        })
        .flatMap((item) => {
          const request = (
            item.field === 'urls' ? plan : extraPlan
          ).requests.find(
            (entry) => entry.line === item.candidate.line.line,
          );
          return request ? [{ ...item, request }] : [];
        });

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
          container: conflicts[0].container,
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
          // 成功地址的重复行一并移除，避免重试时重复建任务
          const succeededUrls = new Set([
            ...collectSucceededUrls(plan.requests, summary.succeededLines),
            ...mediaLines
              .filter((line) => mediaSummary.succeededLines.includes(line.line))
              .map((line) => toUrlKey(line.url)),
          ]);
          form.setFieldsValue({
            urls: removeLinesByUrls(raw, succeededUrls),
          });
        }
      } else if (summary.failed === 0 && mediaSummary.failed === 0) {
        form.setFieldsValue({ urls: '' });
        resolvedContainerRef.current = null;
      }
      const currentExtra = String(form.getFieldValue('extraUris') ?? '');
      if (currentExtra === extraRaw) {
        form.setFieldsValue({
          extraUris: removeLinesByUrls(
            extraRaw,
            collectSucceededUrls(extraPlan.requests, extraSummary.succeededLines),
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
    preflightOverrides,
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
      /** 记录容器已解决地址或移除普通输入的冲突行 */
      const applyResolution = (): void => {
        if (state.container) {
          const current = String(form.getFieldValue('urls') ?? '');
          if (current !== state.draft) {
            return;
          }
          const existing =
            resolvedContainerRef.current?.draft === state.draft
              ? resolvedContainerRef.current.urls
              : new Set<string>();
          existing.add(toUrlKey(state.conflict.url ?? ''));
          resolvedContainerRef.current = {
            draft: state.draft,
            urls: existing,
          };
          return;
        }
        removeUrlLines(form, state.field, state.draft, state.conflict.url ?? '');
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
