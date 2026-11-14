import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PickTorrentSourceResponse,
} from '../../../../../../../main/utils/nodeServer/server/aria2/torrent';
import type {
  TorrentExportResult,
  TorrentJobResult,
  TorrentOptions,
  TorrentProgress,
  TorrentSourceKind,
} from '../../../../../../../main/utils/torrent/types';
import {
  useCancelTorrentJob,
  useExportTorrent,
  usePickTorrentSource,
  useQueryTorrentJob,
  useStartTorrentJob,
} from '../apis';
import { getErrorMessage } from '../utils';

/** 创建种子状态 */
export type CreateTorrentStatus =
  | 'idle'
  | 'hashing'
  | 'ready'
  | 'failed'
  | 'cancelled';

/** 创建种子工作流 */
export interface CreateTorrentWorkflow {
  /** 已选来源 */
  source: PickTorrentSourceResponse | null;
  /** 来源选择中 */
  sourceLoading: boolean;
  /** 当前状态 */
  status: CreateTorrentStatus;
  /** 哈希进度 */
  progress: TorrentProgress;
  /** 创建结果 */
  result: TorrentJobResult | null;
  /** 错误信息 */
  error: string;
  /** 保存中 */
  saving: boolean;
  /** 取消中 */
  cancelling: boolean;
  /** 保存结果 */
  exported: TorrentExportResult | null;
  /** 是否创建后做种 */
  seed: boolean;
  /** 设置做种开关 */
  setSeed: (value: boolean) => void;
  /** 选择来源 */
  pickSource: (kind: TorrentSourceKind) => Promise<void>;
  /** 创建种子 */
  create: (options: Partial<TorrentOptions>) => Promise<void>;
  /** 取消创建 */
  cancel: () => Promise<void>;
  /** 保存种子 */
  save: (seed: boolean) => Promise<void>;
  /** 重置工作流 */
  reset: () => void;
}

/** 初始进度 */
const INITIAL_PROGRESS: TorrentProgress = {
  processed: 0,
  total: 0,
  currentFile: '',
};

/**
 * 管理创建种子的完整交互流程
 * @returns 创建种子工作流
 */
export const useCreateTorrentWorkflow = (): CreateTorrentWorkflow => {
  const [source, setSource] = useState<PickTorrentSourceResponse | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [status, setStatus] = useState<CreateTorrentStatus>('idle');
  const [progress, setProgress] = useState<TorrentProgress>(INITIAL_PROGRESS);
  const [result, setResult] = useState<TorrentJobResult | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [exported, setExported] = useState<TorrentExportResult | null>(null);
  const [seed, setSeed] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [pickResult, pickFetch] = usePickTorrentSource();
  const [, startFetch] = useStartTorrentJob();
  const [, queryFetch] = useQueryTorrentJob();
  const [, cancelFetch] = useCancelTorrentJob();
  const [, exportFetch] = useExportTorrent();
  const queryRef = useRef(queryFetch);
  const busyRef = useRef(false);
  queryRef.current = queryFetch;

  // 轮询创建作业，直到完成、失败或取消
  useEffect(() => {
    if (!jobId || status !== 'hashing') {
      return;
    }
    let active = true;
    const poll = async (): Promise<void> => {
      try {
        const response = await queryRef.current({ data: { id: jobId } });
        if (!active) {
          return;
        }
        const snapshot = response.data;
        setProgress(snapshot.progress);
        if (snapshot.state === 'ready') {
          setResult(snapshot.result);
          setStatus('ready');
        } else if (snapshot.state === 'failed') {
          setError(snapshot.error);
          setStatus('failed');
        } else if (snapshot.state === 'cancelled') {
          setStatus('cancelled');
        }
      } catch (pollError) {
        if (active) {
          setError(getErrorMessage(pollError));
          setStatus('failed');
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 300);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [jobId, status]);

  // 选择来源文件或目录
  const pickSource = useCallback(
    async (kind: TorrentSourceKind): Promise<void> => {
      if (busyRef.current) {
        return;
      }
      busyRef.current = true;
      setSourceLoading(true);
      setError('');
      setExported(null);
      try {
        const response = await pickFetch({ data: { kind } });
        if (response.data) {
          setSource(response.data);
          setStatus('idle');
          setProgress(INITIAL_PROGRESS);
          setResult(null);
          setJobId(null);
        }
      } catch (pickError) {
        setError(getErrorMessage(pickError));
      } finally {
        busyRef.current = false;
        setSourceLoading(false);
      }
    },
    [pickFetch],
  );

  // 创建种子作业
  const create = useCallback(
    async (options: Partial<TorrentOptions>): Promise<void> => {
      if (!source || busyRef.current) {
        return;
      }
      busyRef.current = true;
      setError('');
      setExported(null);
      setResult(null);
      setProgress(INITIAL_PROGRESS);
      setStatus('hashing');
      setJobId(null);
      try {
        const response = await startFetch({
          data: {
            source: { path: source.path, kind: source.kind },
            options,
          },
        });
        setJobId(response.data.id);
      } catch (createError) {
        setError(getErrorMessage(createError));
        setStatus('failed');
      } finally {
        busyRef.current = false;
      }
    },
    [source, startFetch],
  );

  // 取消创建作业
  const cancel = useCallback(async (): Promise<void> => {
    if (!jobId) {
      return;
    }
    setCancelling(true);
    try {
      await cancelFetch({ data: { id: jobId } });
      setStatus('cancelled');
    } catch (cancelError) {
      setError(getErrorMessage(cancelError));
      setStatus('failed');
    } finally {
      setCancelling(false);
      setJobId(null);
    }
  }, [cancelFetch, jobId]);

  // 保存种子文件
  const save = useCallback(
    async (seedAfterCreate: boolean): Promise<void> => {
      if (!jobId || status !== 'ready' || saving) {
        return;
      }
      setSaving(true);
      setError('');
      try {
        const response = await exportFetch({
          data: { id: jobId, seed: seedAfterCreate },
        });
        if (response.data) {
          setExported(response.data);
          setJobId(null);
        }
      } catch (saveError) {
        setError(getErrorMessage(saveError));
      } finally {
        setSaving(false);
      }
    },
    [exportFetch, jobId, saving, status],
  );

  // 重置工作流
  const reset = useCallback((): void => {
    setSource(null);
    setStatus('idle');
    setProgress(INITIAL_PROGRESS);
    setResult(null);
    setError('');
    setExported(null);
    setSeed(false);
    setJobId(null);
    setCancelling(false);
    setSaving(false);
  }, []);

  return {
    source,
    sourceLoading: sourceLoading || pickResult.loading,
    status,
    progress,
    result,
    error,
    saving,
    cancelling,
    exported,
    seed,
    setSeed,
    pickSource,
    create,
    cancel,
    save,
    reset,
  };
};
