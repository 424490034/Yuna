import { t } from '../../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  LegacyDetectResult,
  LegacyImportItem,
  LegacyImportPreview,
  LegacyImportReport,
  LegacyImportSource,
} from '../types';
import { readErrorMessage } from '../utils';
import { useLegacyImportApi } from './useLegacyImportApi';

/** 迁移流程状态 */
export interface LegacyImportFlow {
  /** 输入来源路径 */
  sourcePath: string;
  /** 更新来源路径 */
  setSourcePath: (value: string) => void;
  /** 已识别来源 */
  sources: LegacyImportSource[];
  /** 未识别路径 */
  rejected: LegacyDetectResult['rejected'];
  /** 当前来源 */
  source: LegacyImportSource | null;
  /** 当前预览 */
  preview: LegacyImportPreview | null;
  /** 选中条目 */
  selected: Set<string>;
  /** 迁移报告 */
  report: LegacyImportReport | null;
  /** 错误文本 */
  error: string;
  /** 忙碌状态 */
  busy:
    | 'detect'
    | 'add'
    | 'scan'
    | 'commit'
    | 'cancel'
    | 'activate'
    | null;
  /** 正在激活的任务 */
  activatingTaskId: string | null;
  /** 提交确认框是否打开 */
  confirmOpen: boolean;
  /** 识别默认来源 */
  detectSources: () => Promise<void>;
  /** 添加路径并扫描 */
  addAndScan: () => Promise<void>;
  /** 重新扫描当前来源 */
  rescan: () => Promise<void>;
  /** 使用已识别来源 */
  useSource: (source: LegacyImportSource) => Promise<void>;
  /** 切换单个条目 */
  toggleItem: (itemId: string) => void;
  /** 切换分组 */
  toggleGroup: (items: LegacyImportItem[], checked: boolean) => void;
  /** 打开提交确认 */
  openConfirm: () => void;
  /** 关闭提交确认 */
  closeConfirm: () => void;
  /** 开始迁移 */
  startCommit: () => Promise<void>;
  /** 取消运行 */
  cancelRun: () => Promise<void>;
  /** 激活任务 */
  activateTask: (taskId: string) => Promise<void>;
}

/**
 * 旧版任务迁移流程 Hook
 * @returns 迁移流程状态与操作
 */
export const useLegacyImportFlow = (): LegacyImportFlow => {
  const api = useLegacyImportApi();
  const [sourcePath, setSourcePath] = useState('');
  const [sources, setSources] = useState<LegacyImportSource[]>([]);
  const [rejected, setRejected] = useState<LegacyDetectResult['rejected']>(
    [],
  );
  const [source, setSource] = useState<LegacyImportSource | null>(null);
  const [preview, setPreview] = useState<LegacyImportPreview | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [report, setReport] = useState<LegacyImportReport | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<LegacyImportFlow['busy']>(null);
  const [activatingTaskId, setActivatingTaskId] = useState<string | null>(
    null,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const reportRef = useRef(api.report[1]);
  reportRef.current = api.report[1];

  /**
   * 扫描指定来源
   * @param handle 来源句柄
   */
  const scanHandle = useCallback(
    async (handle: string) => {
      setBusy('scan');
      setError('');
      try {
        const response = await api.scan[1]({
          data: { sourceHandle: handle },
        });
        setPreview(response.data);
        setReport(null);
        setSelected(
          new Set(
            response.data.items
              .filter((item) => item.selectable)
              .map((item) => item.itemId),
          ),
        );
      } catch (scanError) {
        setError(readErrorMessage(scanError));
      } finally {
        setBusy(null);
      }
    },
    [api.scan],
  );

  // 识别默认来源
  const detectSources = useCallback(async () => {
    setBusy('detect');
    setError('');
    try {
      const response = await api.detect[1]({ data: {} });
      setSources(response.data.sources);
      setRejected(response.data.rejected);
      const first = response.data.sources[0] ?? null;
      setSource(first);
      if (first) {
        setSourcePath(first.dataPath);
        await scanHandle(first.sourceHandle);
      } else {
        setPreview(null);
        setError(t("Default legacy data directory not found; enter the path manually"));
      }
    } catch (detectError) {
      setError(readErrorMessage(detectError));
    } finally {
      setBusy(null);
    }
  }, [api.detect, scanHandle]);

  // 添加指定路径并扫描
  const addAndScan = useCallback(async () => {
    const trimmed = sourcePath.trim();
    if (!trimmed) {
      setError(t("Enter the legacy data directory"));
      return;
    }
    setBusy('add');
    setError('');
    try {
      const response = await api.addSource[1]({
        data: { dataPath: trimmed },
      });
      setSource(response.data);
      setSources((previous) => {
        if (
          previous.some(
            (item) => item.sourceHandle === response.data.sourceHandle,
          )
        ) {
          return previous;
        }
        return [...previous, response.data];
      });
      setSourcePath(response.data.dataPath);
      await scanHandle(response.data.sourceHandle);
    } catch (addError) {
      setError(readErrorMessage(addError));
    } finally {
      setBusy(null);
    }
  }, [api.addSource, scanHandle, sourcePath]);

  // 使用已识别来源
  const useSource = useCallback(
    async (next: LegacyImportSource) => {
      setSource(next);
      setSourcePath(next.dataPath);
      await scanHandle(next.sourceHandle);
    },
    [scanHandle],
  );

  // 重新扫描
  const rescan = useCallback(async () => {
    if (!source) {
      return;
    }
    await scanHandle(source.sourceHandle);
  }, [scanHandle, source]);

  // 切换单个条目
  const toggleItem = useCallback((itemId: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, []);

  // 切换分组
  const toggleGroup = useCallback(
    (items: LegacyImportItem[], checked: boolean) => {
      setSelected((previous) => {
        const next = new Set(previous);
        for (const item of items) {
          if (!item.selectable) {
            continue;
          }
          if (checked) {
            next.add(item.itemId);
          } else {
            next.delete(item.itemId);
          }
        }
        return next;
      });
    },
    [],
  );

  // 打开提交确认
  const openConfirm = useCallback(() => setConfirmOpen(true), []);

  // 关闭提交确认
  const closeConfirm = useCallback(() => setConfirmOpen(false), []);

  // 开始迁移
  const startCommit = useCallback(async () => {
    if (!preview || selected.size === 0) {
      return;
    }
    setBusy('commit');
    setError('');
    try {
      const response = await api.commit[1]({
        data: { previewId: preview.previewId, itemIds: [...selected] },
      });
      setReport(response.data);
    } catch (commitError) {
      setError(readErrorMessage(commitError));
    } finally {
      setBusy(null);
      setConfirmOpen(false);
    }
  }, [api.commit, preview, selected]);

  // 取消运行
  const cancelRun = useCallback(async () => {
    if (!report) {
      return;
    }
    setBusy('cancel');
    setError('');
    try {
      const response = await api.cancel[1]({
        data: { runId: report.runId },
      });
      setReport(response.data);
    } catch (cancelError) {
      setError(readErrorMessage(cancelError));
    } finally {
      setBusy(null);
    }
  }, [api.cancel, report]);

  // 激活任务
  const activateTask = useCallback(
    async (taskId: string) => {
      setActivatingTaskId(taskId);
      setError('');
      try {
        await api.activate[1]({ data: { taskId } });
        setReport((previous) => {
          if (!previous) {
            return previous;
          }
          return {
            ...previous,
            items: previous.items.map((item) =>
              item.taskId === taskId
                ? { ...item, activation: 'active' as const }
                : item,
            ),
          };
        });
      } catch (activateError) {
        setError(readErrorMessage(activateError));
      } finally {
        setActivatingTaskId(null);
      }
    },
    [api.activate],
  );

  // 当前轮询运行与阶段
  const pollRunId = report?.runId ?? null;
  const pollStage = report?.stage ?? null;

  // 轮询运行报告直到终态
  useEffect(() => {
    if (
      !pollRunId ||
      (pollStage !== 'backing-up' && pollStage !== 'committing')
    ) {
      return;
    }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const runId = pollRunId;
    const tick = async (): Promise<void> => {
      if (disposed) {
        return;
      }
      try {
        const response = await reportRef.current({ data: { runId } });
        if (disposed) {
          return;
        }
        setReport(response.data);
        if (
          response.data.stage === 'backing-up' ||
          response.data.stage === 'committing'
        ) {
          timer = setTimeout(() => void tick(), 700);
        }
      } catch (pollError) {
        if (!disposed) {
          setError(readErrorMessage(pollError));
          timer = setTimeout(() => void tick(), 1200);
        }
      }
    };
    timer = setTimeout(() => void tick(), 400);
    return () => {
      disposed = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [pollRunId, pollStage]);

  return {
    sourcePath,
    setSourcePath,
    sources,
    rejected,
    source,
    preview,
    selected,
    report,
    error,
    busy,
    activatingTaskId,
    confirmOpen,
    detectSources,
    addAndScan,
    rescan,
    useSource,
    toggleItem,
    toggleGroup,
    openConfirm,
    closeConfirm,
    startCommit,
    cancelRun,
    activateTask,
  };
};
