// info GPT-SoVITS 训练状态与素材管理

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { message } from 'antd';
import type {
  GptSovitsTrainStageKey,
  GptSovitsTrainStatus,
} from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';
import { useGptSovitsRecording } from './useGptSovitsRecording';

/** 训练档位 */
export type TrainTier = 'fast' | 'standard' | 'fine';

/** 训练 Hook 入参 */
export interface UseGptSovitsTrainingInput {
  /** 当前动作 */
  busy: string;
  /** 开始训练 */
  onStart: (payload: Record<string, unknown>) => Promise<void>;
  /** 取消训练 */
  onCancel: () => Promise<void>;
  /** 读取状态 */
  onStatus: () => Promise<GptSovitsTrainStatus>;
  /** 读取日志 */
  onLog: (offset: number, limit: number) => Promise<{ text?: string; offset?: number }>;
  /** 查询素材时长 */
  onDuration: (files: string[]) => Promise<{ seconds: number; files: number; unknown: number; skipped: boolean }>;
  /** 保存录音 */
  onSaveRecording: (dataBase64: string, name: string) => Promise<{ path: string }>;
  /** 训练完成后刷新 */
  onDone: () => Promise<void>;
}

/** 训练轮询间隔 */
const TRAIN_POLL_INTERVAL_MS = 3000;

/** 各档位建议最短秒数 */
export const TRAIN_MIN_SECONDS: Record<TrainTier, number> = {
  fast: 60,
  standard: 120,
  fine: 180,
};

/** 音频/视频扩展名 */
export const TRAIN_MEDIA_EXTENSIONS = [
  'wav', 'mp3', 'flac', 'm4a', 'ogg', 'aac', 'opus', 'wma',
  'mp4', 'mkv', 'mov', 'webm', 'avi', 'flv', 'ts',
];

/** 训练阶段顺序 */
export const TRAIN_STAGE_KEYS: readonly GptSovitsTrainStageKey[] = [
  'collect',
  'separate',
  'slice',
  'asr',
  'dataset',
  'train_s2',
  'train_s1',
  'register',
];

/** GPT-SoVITS 训练状态与素材管理 */
export function useGptSovitsTraining(input: UseGptSovitsTrainingInput) {
  const { busy, onStart, onCancel, onStatus, onLog, onDuration, onSaveRecording, onDone } = input;
  const { t } = useI18n();
  const [, pick] = useYunaWindowPick();
  const [name, setName] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [tier, setTier] = useState<TrainTier>('standard');
  const [s2Epochs, setS2Epochs] = useState(8);
  const [s1Epochs, setS1Epochs] = useState(15);
  const [separate, setSeparate] = useState(true);
  const [force, setForce] = useState(false);
  const [status, setStatus] = useState<GptSovitsTrainStatus | null>(null);
  const [log, setLog] = useState('');
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [duration, setDuration] = useState(0);
  const offsetRef = useRef(0);
  const doneRef = useRef(false);

  /** 追加入参文件（去重） */
  const addFiles = useCallback((paths: string[]) => {
    const valid = paths.map((item) => item.trim()).filter(Boolean);
    if (valid.length === 0) return;
    setFiles((prev) => Array.from(new Set([...prev, ...valid])));
  }, []);

  /** 移除素材 */
  const removeFile = useCallback((file: string) => {
    setFiles((prev) => prev.filter((item) => item !== file));
  }, []);

  /** 读取状态并追加日志 */
  const refresh = useCallback(async () => {
    try {
      const next = await onStatus();
      setStatus(next);
      const logResult = await onLog(offsetRef.current, 200);
      if (logResult.text) {
        setLog((prev) => prev + logResult.text);
        offsetRef.current = logResult.offset ?? offsetRef.current + logResult.text.length;
      }
      if (next.running === true) setRunning(true);
      /** 服务端完成态：running=false 且 ok=true */
      const finished = (next.running === false && next.ok === true) || next.done === true;
      /** 服务端失败态：running=false 且 ok=false，或带错误 */
      const failed = (next.running === false && next.ok === false) || Boolean(next.error);
      if (finished || failed) setRunning(false);
      if (finished && !doneRef.current) {
        doneRef.current = true;
        await onDone().catch(() => undefined);
      }
    } catch {
      // info 训练未启动时忽略日志读取失败
    }
  }, [onDone, onLog, onStatus]);

  /** 轮询最新引用 */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  /** 训练期间轮询 */
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      void refreshRef.current().catch(() => undefined);
    }, TRAIN_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [running]);

  /** 首次挂载同步一次训练状态，便于恢复已在进行/已完成的训练 */
  useEffect(() => {
    void refreshRef.current().catch(() => undefined);
  }, []);

  /** 素材变化后延迟查询时长 */
  const durationRef = useRef(onDuration);
  durationRef.current = onDuration;
  const filesRef = useRef(files);
  filesRef.current = files;
  const filesKey = files.join('\n');
  useEffect(() => {
    const current = filesRef.current;
    if (current.length === 0) {
      setDuration(0);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      durationRef.current(current)
        .then((result) => setDuration(result.seconds))
        .catch(() => setDuration(0));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [filesKey]);

  /** 选择训练文件（多选） */
  const handlePickFiles = useCallback(async () => {
    const picked = await pick({
      data: {
        mode: 'open',
        kind: 'file',
        multi: true,
        title: t('settings.gptsovits.trainPick'),
        filters: [{ name: 'Media', extensions: TRAIN_MEDIA_EXTENSIONS }],
      },
    });
    if (picked.data?.ok) addFiles(picked.data.paths ?? []);
  }, [addFiles, pick, t]);

  /** 选择训练目录 */
  const handlePickDir = useCallback(async () => {
    const picked = await pick({
      data: { mode: 'open', kind: 'directory', title: t('settings.gptsovits.trainPickTitle') },
    });
    if (picked.data?.ok && picked.data.path) addFiles([picked.data.path]);
  }, [addFiles, pick, t]);

  /** 拖拽文件入列 */
  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      const paths = Array.from(event.dataTransfer.files ?? [])
        .map((file) => window.yunaShell?.getPathForFile?.(file) ?? '')
        .filter(Boolean);
      if (paths.length === 0) {
        message.warning(t('settings.gptsovits.trainDropUnavailable'));
        return;
      }
      addFiles(paths);
    },
    [addFiles, t],
  );

  /** 录音开关 */
  const { recording, toggleRecord } = useGptSovitsRecording({
    onSaveRecording,
    addFiles,
    disabled: running,
  });

  /** 开始训练（可强制忽略素材时长不足） */
  const handleStart = useCallback(async (forceOverride?: boolean) => {
    const effectiveForce = forceOverride ?? force;
    if (forceOverride) setForce(true);
    setLog('');
    offsetRef.current = 0;
    doneRef.current = false;
    await onStart({
      name,
      tier,
      files,
      separate,
      force: effectiveForce,
      s2_epochs: s2Epochs,
      s1_epochs: s1Epochs,
    });
    setRunning(true);
    await Promise.all([
      refreshRef.current().catch(() => undefined),
      durationRef.current(files)
        .then((result) => setDuration(result.seconds))
        .catch(() => undefined),
    ]);
  }, [files, force, name, onStart, s1Epochs, s2Epochs, separate, tier]);

  /** 取消训练 */
  const handleCancel = useCallback(async () => {
    await onCancel();
    setRunning(false);
    await refreshRef.current().catch(() => undefined);
  }, [onCancel]);

  /** 建议时长 */
  const minSeconds = TRAIN_MIN_SECONDS[tier];
  /** 时长不足提示 */
  const durationLow = duration > 0 && duration < minSeconds;

  return {
    busy,
    name,
    setName,
    files,
    tier,
    setTier,
    s2Epochs,
    setS2Epochs,
    s1Epochs,
    setS1Epochs,
    separate,
    setSeparate,
    force,
    setForce,
    status,
    log,
    running,
    recording,
    dragging,
    setDragging,
    duration,
    minSeconds,
    durationLow,
    handlePickFiles,
    handlePickDir,
    handleDrop,
    toggleRecord,
    handleStart,
    handleCancel,
    refresh,
    removeFile,
  };
}

/** 训练 Hook 返回类型 */
export type GptSovitsTrainingState = ReturnType<typeof useGptSovitsTraining>;
