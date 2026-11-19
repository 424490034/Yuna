import { useCallback, useMemo, useState } from 'react';
import { t } from '../../../i18n';
import {
  useListMediaMergeSegments,
  useMergeMediaSegments,
  type MediaDownloadTask,
  type MediaMergeSegmentInfo,
} from '../../../../../apis/aria2/media';

/** 手动合并状态 */
export interface MediaMergeState {
  /** 当前任务 */
  task: MediaDownloadTask | null;
  /** 可选分片 */
  segments: MediaMergeSegmentInfo[];
  /** 已选分片（有序） */
  selected: string[];
  /** 输出文件名 */
  filename: string;
  /** 分片加载中 */
  loadingSegments: boolean;
  /** 提交中 */
  submitting: boolean;
  /** 错误信息 */
  error: string;
  /** 打开合并弹窗 */
  open: (task: MediaDownloadTask) => void;
  /** 关闭合并弹窗 */
  close: () => void;
  /** 切换分片选择 */
  toggle: (name: string) => void;
  /** 调整分片顺序 */
  move: (name: string, offset: number) => void;
  /** 更新输出文件名 */
  setFilename: (value: string) => void;
  /** 提交合并 */
  submit: () => Promise<boolean>;
}

/**
 * 媒体手动合并交互状态
 * @param onSuccess 合并成功回调
 * @returns 合并状态
 */
export const useMediaMerge = (onSuccess?: () => void): MediaMergeState => {
  const [, fetchSegments] = useListMediaMergeSegments();
  const [, mergeRequest] = useMergeMediaSegments();
  const [task, setTask] = useState<MediaDownloadTask | null>(null);
  const [segments, setSegments] = useState<MediaMergeSegmentInfo[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [filename, setFilename] = useState('');
  const [loadingSegments, setLoadingSegments] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // 打开弹窗并加载分片
  const open = useCallback(
    (nextTask: MediaDownloadTask): void => {
      setTask(nextTask);
      setSegments([]);
      setSelected([]);
      setFilename('');
      setError('');
      setLoadingSegments(true);
      void fetchSegments({ data: { id: nextTask.id } })
        .then((response) => {
          const next = response?.data?.segments;
          setSegments(Array.isArray(next) ? next : []);
        })
        .catch((err: Error) => {
          setError(err.message || t('Failed to load merge segments'));
        })
        .finally(() => {
          setLoadingSegments(false);
        });
    },
    [fetchSegments],
  );

  // 关闭弹窗
  const close = useCallback((): void => {
    if (submitting) {
      return;
    }
    setTask(null);
    setSegments([]);
    setSelected([]);
    setError('');
  }, [submitting]);

  // 切换分片选择
  const toggle = useCallback((name: string): void => {
    setSelected((prev) =>
      prev.includes(name)
        ? prev.filter((item) => item !== name)
        : [...prev, name],
    );
  }, []);

  // 调整选择顺序
  const move = useCallback((name: string, offset: number): void => {
    setSelected((prev) => {
      const index = prev.indexOf(name);
      const target = index + offset;
      if (index < 0 || target < 0 || target >= prev.length) {
        return prev;
      }
      const next = [...prev];
      next[index] = next[target];
      next[target] = name;
      return next;
    });
  }, []);

  // 提交合并
  const submit = useCallback(async (): Promise<boolean> => {
    if (!task || selected.length === 0 || submitting) {
      return false;
    }
    setSubmitting(true);
    setError('');
    try {
      await mergeRequest({
        data: {
          id: task.id,
          segments: selected,
          ...(filename.trim() ? { filename: filename.trim() } : {}),
        },
      });
      setTask(null);
      setSelected([]);
      onSuccess?.();
      return true;
    } catch (err) {
      setError((err as Error).message || t('Manual merge failed'));
      return false;
    } finally {
      setSubmitting(false);
    }
  }, [filename, mergeRequest, onSuccess, selected, submitting, task]);

  return useMemo(
    () => ({
      task,
      segments,
      selected,
      filename,
      loadingSegments,
      submitting,
      error,
      open,
      close,
      toggle,
      move,
      setFilename,
      submit,
    }),
    [
      error,
      filename,
      loadingSegments,
      move,
      open,
      close,
      segments,
      selected,
      submit,
      submitting,
      task,
      toggle,
    ],
  );
};
