import { useCallback, useEffect, useRef, useState } from 'react';
import { useMessage } from '../../../../../../../../../hooks/useMessage';
import { useMenubarPopupMutex } from '../../../../../hooks/useMenubarPopupMutex';
import {
  useAIKKRecordingSessionAcquire,
  useAIKKRecordingSessionRelease,
  useAIKKRecordingSessionRenew,
} from '../../../../../../../../../apis/ai/aiKK';
import {
  useRecordingConfigQuery,
  useRecordingConfigUpdate,
  useRecordingHistoryCreate,
  useRecordingHistoryDelete,
  useRecordingHistoryQuery,
} from '../../../../../../../../../apis/wallpaper/recording';
import { useRecorderFullGetDesktopSource } from '../../../../../../../../recorderFull/apis/recorderFull';
import type { RecordingHistoryItemModel, RecordingPopupModel } from '../types';
import { useRecordingFile } from './useRecordingFile';

type RecordingSourceKind = 'system-audio' | 'microphone' | 'mixed';

type RecordingRuntime = {
  mediaStream: MediaStream | null;
  micStream: MediaStream | null;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  startedAt: number;
  pausedAt: number;
  pausedCount: number;
  mimeType: string;
  fileName: string;
  audioContext: AudioContext;
  sourceKind: RecordingSourceKind;
};

const DEFAULT_MIME_TYPE = 'audio/webm';
const DEFAULT_TIMER_TEXT = '00:00';
const RECORDING_POPUP_OWNER = 'recording-popup';
const RECORDING_SESSION_TTL_MS = 45_000;
const RECORDING_SESSION_RENEW_INTERVAL_MS = 30_000;

const formatElapsed = (elapsedMs: number) => {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

const buildRecordingFileName = (now: number, mimeType: string) => {
  const ext = mimeType.includes('webm') ? 'webm' : 'wav';
  return `recording-${now}.${ext}`;
};

const getAudioMimeType = () => {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];

  return (
    candidates.find((item) => MediaRecorder.isTypeSupported(item)) ??
    DEFAULT_MIME_TYPE
  );
};

export const useRecordingPopupState = (): RecordingPopupModel => {
  const { isOpen, open, close, toggle, popupRef } =
    useMenubarPopupMutex('recording-popup');
  const { success, error, warning } = useMessage();
  const runtimeRef = useRef<RecordingRuntime | null>(null);
  const timerRef = useRef<number | null>(null);
  const renewTimerRef = useRef<number | null>(null);
  const sessionAcquiredRef = useRef(false);
  const [elapsedText, setElapsedText] = useState(DEFAULT_TIMER_TEXT);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isLoadingRecording, setIsLoadingRecording] = useState(false);
  const [configState, setConfigState] = useState({
    microphoneEnabled: true,
    systemAudioEnabled: true,
  });
  const { convertAndSaveBlobToFile } = useRecordingFile();
  const [, queryConfig] = useRecordingConfigQuery();
  const [, updateConfig] = useRecordingConfigUpdate();
  const [historyResult, queryHistory] = useRecordingHistoryQuery();
  const [, createHistory] = useRecordingHistoryCreate();
  const [, deleteHistory] = useRecordingHistoryDelete();
  const [, getDesktopSource] = useRecorderFullGetDesktopSource();
  const [, acquireRecordingSession] = useAIKKRecordingSessionAcquire();
  const [, releaseRecordingSession] = useAIKKRecordingSessionRelease();
  const [, renewRecordingSession] = useAIKKRecordingSessionRenew();

  const queryConfigRef = useRef(queryConfig);
  queryConfigRef.current = queryConfig;

  const queryHistoryRef = useRef(queryHistory);
  queryHistoryRef.current = queryHistory;

  const refreshConfig = useCallback(async () => {
    const response = await queryConfigRef.current();
    const data = response?.data?.data;
    if (data) {
      setConfigState({
        microphoneEnabled: !!data.microphoneEnabled,
        systemAudioEnabled: !!data.systemAudioEnabled,
      });
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    await queryHistoryRef.current({ data: { page: 1, pageSize: 20 } });
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const syncTimer = useCallback(() => {
    stopTimer();
    timerRef.current = window.setInterval(() => {
      const runtime = runtimeRef.current;
      if (!runtime || runtime.pausedAt > 0) {
        return;
      }
      setElapsedText(formatElapsed(Date.now() - runtime.startedAt));
    }, 1000);
  }, [stopTimer]);

  const stopRenewRecordingSession = useCallback(() => {
    if (renewTimerRef.current !== null) {
      window.clearInterval(renewTimerRef.current);
      renewTimerRef.current = null;
    }
  }, []);

  const startRenewRecordingSession = useCallback(() => {
    stopRenewRecordingSession();
    renewTimerRef.current = window.setInterval(() => {
      void renewRecordingSession({
        data: {
          owner: RECORDING_POPUP_OWNER,
          ttlMs: RECORDING_SESSION_TTL_MS,
        },
      });
    }, RECORDING_SESSION_RENEW_INTERVAL_MS);
  }, [renewRecordingSession, stopRenewRecordingSession]);

  const releasePopupRecordingSession = useCallback(
    async (reason: 'manual' | 'permission-denied' | 'unmount') => {
      stopRenewRecordingSession();
      if (!sessionAcquiredRef.current) {
        return;
      }
      sessionAcquiredRef.current = false;
      await releaseRecordingSession({
        data: {
          owner: RECORDING_POPUP_OWNER,
          reason,
        },
      });
    },
    [releaseRecordingSession, stopRenewRecordingSession],
  );

  const createHistoryRef = useRef(createHistory);
  createHistoryRef.current = createHistory;

  const persistHistory = useCallback(async () => {
    const runtime = runtimeRef.current;
    if (!runtime) {
      return;
    }

    try {
      const blob = new Blob(runtime.chunks, { type: runtime.mimeType });
      setIsConverting(true);

      const savedFile = await convertAndSaveBlobToFile(blob, runtime.fileName);
      const duration = Math.max(
        1,
        Math.floor((Date.now() - runtime.startedAt) / 1000),
      );

      if (!savedFile) {
        warning('已取消保存');
        return;
      }

      await createHistoryRef.current({
        data: {
          data: {
            title: `录音 ${new Date(runtime.startedAt).toLocaleString()}`,
            filePath: savedFile.filePath,
            fileName: savedFile.fileName,
            duration,
            fileSize: savedFile.fileSize,
            mimeType: 'audio/mp3',
            audioSource: runtime.sourceKind,
            pausedCount: runtime.pausedCount,
          },
        },
      });

      await refreshHistory();
      success('录音已保存');
    } catch (err) {
      error(err instanceof Error ? err.message : '录音保存失败');
    } finally {
      await releasePopupRecordingSession('manual');
      runtimeRef.current = null;
      setSaving(false);
      setIsRecording(false);
      setIsPaused(false);
      setIsConverting(false);
      setElapsedText(DEFAULT_TIMER_TEXT);
    }
  }, [
    convertAndSaveBlobToFile,
    error,
    refreshHistory,
    releasePopupRecordingSession,
    success,
    warning,
  ]);

  const stopRecording = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !runtime.recorder) {
      return;
    }

    setSaving(true);
    runtime.recorder.stop();
    runtime.mediaStream?.getTracks().forEach((track) => track.stop());
    runtime.micStream?.getTracks().forEach((track) => track.stop());
    void runtime.audioContext.close();
    stopTimer();
  }, [stopTimer]);

  const persistHistoryRef = useRef(persistHistory);
  persistHistoryRef.current = persistHistory;

  const getDesktopSourceRef = useRef(getDesktopSource);
  getDesktopSourceRef.current = getDesktopSource;

  const startRecording = useCallback(async () => {
    if (isRecording) {
      return;
    }

    const startedAt = Date.now();
    const mimeType = getAudioMimeType();
    const fileName = buildRecordingFileName(startedAt, mimeType);
    setIsLoadingRecording(true);

    try {
      const enableMic = configState.microphoneEnabled;
      const enableSystem = configState.systemAudioEnabled;
      if (!enableMic && !enableSystem) {
        warning('请至少开启一个录音来源');
        return;
      }

      const sourceKind = enableMic && enableSystem ? 'mixed' : enableSystem ? 'system-audio' : 'microphone';
      const session = await acquireRecordingSession({
        data: {
          owner: RECORDING_POPUP_OWNER,
          sourceKind,
          ttlMs: RECORDING_SESSION_TTL_MS,
        },
      });
      if (!session?.data?.success) {
        warning(
          session?.data?.success === false
            ? session.data.error
            : '当前正在录音，请稍后再试',
        );
        return;
      }
      sessionAcquiredRef.current = true;

      const audioContext = new AudioContext();
      const destination = audioContext.createMediaStreamDestination();
      const chunks: Blob[] = [];
      let micStream: MediaStream | null = null;
      let systemStream: MediaStream | null = null;

      if (enableSystem) {
        const resp = await getDesktopSourceRef.current();
        const source = resp?.data ?? null;

        if (source?.id) {
          const constraints = {
            audio: {
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: source.id,
              },
            },
            video: {
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: source.id,
              },
            },
          };

          systemStream = await navigator.mediaDevices.getUserMedia(
            constraints as MediaStreamConstraints,
          );
        } else {
          systemStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
        }

        const sourceNode = audioContext.createMediaStreamSource(systemStream);
        sourceNode.connect(destination);
      }

      if (enableMic) {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const sourceNode = audioContext.createMediaStreamSource(micStream);
        sourceNode.connect(destination);
      }

      const recorder = new MediaRecorder(destination.stream, { mimeType });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      recorder.onstop = () => {
        void persistHistoryRef.current();
      };
      recorder.start();

      runtimeRef.current = {
        mediaStream: systemStream,
        micStream,
        recorder,
        chunks,
        startedAt,
        pausedAt: 0,
        pausedCount: 0,
        mimeType,
        fileName,
        audioContext,
        sourceKind:
          enableMic && enableSystem
            ? 'mixed'
            : enableSystem
              ? 'system-audio'
              : 'microphone',
      };

      setIsRecording(true);
      setIsPaused(false);
      setElapsedText(DEFAULT_TIMER_TEXT);
      syncTimer();
      startRenewRecordingSession();
      success('开始录音');
    } catch (err) {
      await releasePopupRecordingSession('permission-denied');
      error(err instanceof Error ? err.message : '开始录音失败');
    } finally {
      setIsLoadingRecording(false);
    }
  }, [
    acquireRecordingSession,
    configState.microphoneEnabled,
    configState.systemAudioEnabled,
    error,
    isRecording,
    releasePopupRecordingSession,
    startRenewRecordingSession,
    success,
    syncTimer,
    warning,
  ]);

  const togglePauseResume = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime?.recorder) {
      return;
    }

    if (runtime.recorder.state === 'recording') {
      runtime.recorder.pause();
      runtime.pausedCount += 1;
      runtime.pausedAt = Date.now();
      stopTimer();
      setIsPaused(true);
      return;
    }

    if (runtime.recorder.state === 'paused') {
      runtime.recorder.resume();
      runtime.pausedAt = 0;
      setIsPaused(false);
      syncTimer();
    }
  }, [stopTimer, syncTimer]);

  const handleStop = useCallback(() => {
    void stopRecording();
  }, [stopRecording]);

  const deleteHistoryRef = useRef(deleteHistory);
  deleteHistoryRef.current = deleteHistory;

  const handleDelete = useCallback(
    async (id: number) => {
      await deleteHistoryRef.current({ data: { id } });
      await refreshHistory();
      success('录音已删除');
    },
    [refreshHistory, success],
  );

  const handlePlay = useCallback(async (item: RecordingHistoryItemModel) => {
    const fileUrl = item.filePath.startsWith('file://')
      ? item.filePath
      : new URL(`file:///${item.filePath.replaceAll('\\', '/')}`).href;
    const audio = new Audio(fileUrl);
    await audio.play();
  }, []);

  const updateConfigRef = useRef(updateConfig);
  updateConfigRef.current = updateConfig;

  const handleUpdateConfig = useCallback(
    async (
      key: 'microphoneEnabled' | 'systemAudioEnabled',
      checked: boolean,
    ) => {
      setConfigState((prev) => ({ ...prev, [key]: checked }));
      await updateConfigRef.current({
        data: { data: { [key]: checked ? 1 : 0 } },
      });
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    void refreshConfig();
    void refreshHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    return () => {
      stopTimer();
      void releasePopupRecordingSession('unmount');
    };
  }, [releasePopupRecordingSession, stopTimer]);

  const historyData = historyResult.data?.data;

  return {
    isOpen,
    open,
    toggle,
    close,
    popupRef,
    config: {
      microphone: {
        checked: configState.microphoneEnabled,
        loading: false,
        onChange: (checked) => {
          void handleUpdateConfig('microphoneEnabled', checked);
        },
      },
      systemAudio: {
        checked: configState.systemAudioEnabled,
        loading: false,
        onChange: (checked) => {
          void handleUpdateConfig('systemAudioEnabled', checked);
        },
      },
      saving,
    },
    history: {
      items: historyData?.list ?? [],
      total: Number(historyData?.total ?? 0),
      page: Number(historyData?.page ?? 1),
      pageSize: Number(historyData?.pageSize ?? 20),
      loading: !!historyResult.loading,
      refreshing: !!historyResult.loading,
      onPageChange: (page, pageSize) => {
        void queryHistory({ data: { page, pageSize } });
      },
      onDelete: handleDelete,
      onPlay: handlePlay,
    },
    status: {
      isRecording,
      isPaused,
      isConverting,
      elapsedText,
      loading: isLoadingRecording,
      onStartRecording: startRecording,
      onTogglePauseResume: togglePauseResume,
      onStop: handleStop,
    },
  };
};
