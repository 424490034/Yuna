import { t } from '../../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormInstance } from 'antd';
import { useAddTorrentTask } from '../../../../../apis/aria2/task';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AddTaskFormValues, TorrentEntry } from '../types';
import { toLines } from '../utils';
import {
  findTorrentConflictCandidates,
  toTorrentConflict,
} from '../duplicates';
import type { ConflictAction, DuplicateConflict } from '../duplicates';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** 种子提交参数 */
export interface UseTorrentSubmitParams {
  /** 表单实例 */
  form: FormInstance<AddTaskFormValues>;
  /** 种子条目 */
  entries: TorrentEntry[];
  /** InfoHash 归属映射 */
  hashOwners: ReadonlyMap<string, DownloadTaskView>;
  /** 移除种子条目 */
  removeEntry: (key: string) => void;
  /** 提交成功的回调 */
  onSubmitted: () => void;
}

/** 种子提交结果 */
export interface UseTorrentSubmitResult {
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
  /** 提交种子 */
  submitTorrent: () => Promise<boolean>;
  /** 处理冲突 */
  resolveConflict: (action: ConflictAction) => Promise<void>;
  /** 稍后处理，保留草稿 */
  dismissConflict: () => void;
}

/** 内部冲突状态 */
interface TorrentConflictState {
  /** 结构化冲突 */
  conflict: DuplicateConflict;
  /** 命中的种子条目 */
  entry?: TorrentEntry;
  /** 命中的磁力链接 */
  magnet?: string;
}

/** 种子添加结果 */
interface TorrentAddResult {
  /** 是否成功 */
  ok: boolean;
  /** 名称 */
  name: string;
  /** 失败原因 */
  error: string;
}

/**
 * 构建种子基础选项
 * @param values 表单值
 * @returns 引擎选项
 */
const buildBaseOptions = (
  values: AddTaskFormValues,
): Record<string, string> => {
  const options: Record<string, string> = {};
  if (values.dir) {
    options.dir = values.dir;
  }
  if (values.maxDownloadLimit) {
    options['max-download-limit'] = String(values.maxDownloadLimit);
  }
  if (values.maxUploadLimit) {
    options['max-upload-limit'] = String(values.maxUploadLimit);
  }
  if (values.seedRatio !== undefined && values.seedRatio !== null) {
    options['seed-ratio'] = String(values.seedRatio);
  }
  if (values.seedTime !== undefined && values.seedTime !== null) {
    options['seed-time'] = String(values.seedTime);
  }
  return options;
};

/**
 * 构建单个种子条目选项
 * @param entry 种子条目
 * @param baseOptions 基础选项
 * @returns 引擎选项
 */
const buildEntryOptions = (
  entry: TorrentEntry,
  baseOptions: Record<string, string>,
): Record<string, string> => {
  const options = { ...baseOptions };
  if (
    entry.metadata &&
    entry.selected.length > 0 &&
    entry.selected.length < entry.metadata.files.length
  ) {
    options['select-file'] = entry.selected.join(',');
  }
  return options;
};

/**
 * 种子任务提交
 * @param params 提交参数
 * @returns 提交状态与冲突处理
 */
export const useTorrentSubmit = ({
  form,
  entries,
  hashOwners,
  removeEntry,
  onSubmitted,
}: UseTorrentSubmitParams): UseTorrentSubmitResult => {
  const message = useMessage();
  const [submitting, setSubmitting] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState('');
  const [conflictState, setConflictState] =
    useState<TorrentConflictState | null>(null);
  const [conflictPosition, setConflictPosition] = useState<{
    index: number;
    total: number;
  } | null>(null);
  // 提交互斥，避免冲突处理与普通提交并发
  const busyRef = useRef(false);
  // 冲突进度，按首次检测的总数逐项推进
  const progressRef = useRef<{ total: number; resolved: number } | null>(null);
  // 已解决但尚未从状态中移除的条目
  const ignoredEntriesRef = useRef(new Set<string>());
  // 已解决但尚未清空的磁力链接
  const ignoredMagnetRef = useRef<string | null>(null);
  const [, addTorrent] = useAddTorrentTask({ torrent: '' });

  // 条目已从状态移除后清理忽略标记，避免影响后续重新添加
  useEffect(() => {
    const keys = new Set(entries.map((entry) => entry.key));
    ignoredEntriesRef.current.forEach((key) => {
      if (!keys.has(key)) {
        ignoredEntriesRef.current.delete(key);
      }
    });
    const currentMagnet = String(form.getFieldValue('magnet') ?? '');
    if (
      ignoredMagnetRef.current !== null &&
      currentMagnet !== ignoredMagnetRef.current
    ) {
      ignoredMagnetRef.current = null;
    }
  }, [entries, form]);

  /** 提交种子 */
  const submitTorrent = useCallback(async (): Promise<boolean> => {
    if (busyRef.current) {
      return false;
    }
    busyRef.current = true;
    try {
      setError('');
      const values = form.getFieldsValue(true);
      const activeEntries = entries.filter(
        (entry) => !ignoredEntriesRef.current.has(entry.key),
      );
      const rawMagnet = values.magnet?.trim() ?? '';
      const magnet =
        rawMagnet === ignoredMagnetRef.current ? '' : rawMagnet;
      if (activeEntries.length === 0 && !magnet) {
        const notice = t("Select a torrent file or enter a magnet link");
        setError(notice);
        message.error(notice);
        return false;
      }
      const emptySelection = activeEntries.find(
        (entry) => entry.metadata && entry.selected.length === 0,
      );
      if (emptySelection) {
        const notice = t("Select at least one file for {0}", {
          "0": emptySelection.name,
        });
        setError(notice);
        message.error(notice);
        return false;
      }

      const candidates = findTorrentConflictCandidates(
        activeEntries,
        magnet,
        hashOwners,
      );
      if (candidates.length > 0) {
        const progress = progressRef.current ?? {
          total: candidates.length,
          resolved: 0,
        };
        progressRef.current = progress;
        const candidate = candidates[0];
        setConflictPosition({
          index: Math.min(progress.resolved + 1, progress.total),
          total: progress.total,
        });
        setConflictState({
          conflict: toTorrentConflict(candidate),
          entry: candidate.entry,
          magnet: candidate.magnet,
        });
        return false;
      }
      progressRef.current = null;
      setConflictPosition(null);
      setConflictState(null);

      const baseOptions = buildBaseOptions(values);

      /** 添加单个种子条目并返回结果 */
      const addEntry = async (entry: TorrentEntry): Promise<TorrentAddResult> => {
        try {
          const result = await addTorrent({
            data: {
              torrent: entry.base64,
              options: buildEntryOptions(entry, baseOptions),
            },
          });
          return {
            ok: Boolean(result.data && result.data.length > 0),
            name: entry.name,
            error: '',
          };
        } catch (entryError) {
          return {
            ok: false,
            name: entry.name,
            error:
              (entryError as Error).message || t("Failed to create task"),
          };
        }
      };

      setSubmitting(true);
      const results = await Promise.all(activeEntries.map(addEntry));
      const failures = results.filter((item) => !item.ok);
      let successCount = results.length - failures.length;
      // 磁力链接是否提交成功，用于部分失败时清理输入
      let magnetSucceeded = false;

      if (magnet) {
        try {
          const result = await addTorrent({
            data: {
              torrent: magnet,
              uris: toLines(values.extraUris),
              options: baseOptions,
            },
          });
          if (result.data && result.data.length > 0) {
            successCount += 1;
            magnetSucceeded = true;
          } else {
            failures.push({
              ok: false,
              name: t("Magnet link"),
              error: t("Failed to create task"),
            });
          }
        } catch (magnetError) {
          failures.push({
            ok: false,
            name: t("Magnet link"),
            error:
              (magnetError as Error).message || t("Failed to create task"),
          });
        }
      }

      if (successCount === 0) {
        const notice = failures[0]?.error || t("Failed to create task");
        setError(notice);
        message.error(notice);
        return false;
      }
      if (failures.length > 0) {
        // 保留失败项，移除已成功项，避免重试时重复提交
        results.forEach((item, index) => {
          if (item.ok) {
            removeEntry(activeEntries[index].key);
          }
        });
        if (magnetSucceeded) {
          form.setFieldsValue({ magnet: '' });
        }
        setError(failures[0].error || t("Failed to create task"));
        message.warning(
          t("Added {0} tasks, {1} failed: {2}", { "0": successCount, "1": failures.length, "2": failures[0].name }),
        );
        return false;
      }
      message.success(t("Added {0} tasks", { "0": successCount }));
      onSubmitted();
      return true;
    } finally {
      setSubmitting(false);
      busyRef.current = false;
    }
  }, [addTorrent, entries, form, hashOwners, message, onSubmitted, removeEntry]);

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

  /** 移除已解决的冲突条目 */
  const removeResolved = useCallback(
    (state: TorrentConflictState): void => {
      if (state.entry) {
        ignoredEntriesRef.current.add(state.entry.key);
        removeEntry(state.entry.key);
        return;
      }
      if (state.magnet !== undefined) {
        ignoredMagnetRef.current = state.magnet;
        const current = String(form.getFieldValue('magnet') ?? '');
        if (current === state.magnet) {
          form.setFieldsValue({ magnet: '' });
        }
      }
    },
    [form, removeEntry],
  );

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
      try {
        if (action === 'view-existing') {
          removeResolved(state);
          message.info(
            t("Opened the existing task: {0}", {
              "0": state.conflict.existingTaskName ?? state.conflict.name,
            }),
          );
        } else {
          const values = form.getFieldsValue(true);
          const baseOptions = buildBaseOptions(values);
          const duplicatePolicy =
            action === 'use-existing' ? 'use-existing' : 'create-copy';
          const result = state.entry
            ? await addTorrent({
                data: {
                  torrent: state.entry.base64,
                  options: buildEntryOptions(state.entry, baseOptions),
                  duplicatePolicy,
                },
              })
            : await addTorrent({
                data: {
                  torrent: state.magnet ?? '',
                  uris: toLines(values.extraUris),
                  options: baseOptions,
                  duplicatePolicy,
                },
              });
          const ok = Boolean(result.data && result.data.length > 0);
          if (!ok) {
            const notice = t("Failed to create task");
            setError(notice);
            message.error(notice);
            return;
          }
          removeResolved(state);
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
        const currentValues = form.getFieldsValue(true);
        const remainingEntries = entries.filter(
          (entry) => !ignoredEntriesRef.current.has(entry.key),
        );
        const currentMagnet = currentValues.magnet?.trim() ?? '';
        const remainingMagnet =
          currentMagnet === ignoredMagnetRef.current ? '' : currentMagnet;
        if (remainingEntries.length > 0 || remainingMagnet) {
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
        await submitTorrent();
      }
    },
    [
      addTorrent,
      bumpProgress,
      conflictState,
      entries,
      form,
      message,
      onSubmitted,
      removeResolved,
      submitTorrent,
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
    submitting,
    resolving,
    error,
    conflict: conflictState?.conflict ?? null,
    conflictPosition,
    submitTorrent,
    resolveConflict,
    dismissConflict,
  };
};
