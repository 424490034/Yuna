// info 本地模型管理状态与轮询
// info 集中处理状态查询、下载轮询与下载源读取，具体操作交由操作 Hook

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from '../../../i18n/types';
import {
  DEFAULT_LOCAL_STT_TIER,
  DEFAULT_LOCAL_TTS_MODEL,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import { useLocalModelSettingsGet, useLocalModelStatus } from './localModelsApi';
import {
  INITIAL_PROGRESS,
  INITIAL_PROGRESS_INFO,
  INITIAL_STATUSES,
  STATUS_POLL_INTERVAL,
  buildQuery,
} from './localModelsModel';
import { useLocalModelActions } from './useLocalModelActions';
import type {
  LocalModelKind,
  LocalModelsController,
  LocalModelQuery,
  LocalModelStatusPayload,
} from './localModels.types';

/** 本地模型管理状态与操作 Hook */
export function useLocalModels(t: TFunction): LocalModelsController {
  const [statuses, setStatuses] = useState(INITIAL_STATUSES);
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const [progressInfo, setProgressInfo] = useState<Record<LocalModelKind, LocalModelStatusPayload | null>>(
    INITIAL_PROGRESS_INFO,
  );
  const [downloadingKinds, setDownloadingKinds] = useState<Set<LocalModelKind>>(new Set());
  const [sttTier, setSttTier] = useState<LocalSttTier>(DEFAULT_LOCAL_STT_TIER);
  const [ttsModel, setTtsModel] = useState<LocalTtsModelId>(DEFAULT_LOCAL_TTS_MODEL);
  const [mirrorInput, setMirrorInput] = useState('');
  const [mirrorSaving, setMirrorSaving] = useState(false);

  const [, queryStatus] = useLocalModelStatus();
  const [, settingsGet] = useLocalModelSettingsGet();

  /** 应用一次状态快照并同步下载集合 */
  const applySnapshot = useCallback(
    (kind: LocalModelKind, payload: LocalModelStatusPayload) => {
      const nextStatus = payload.status;
      setStatuses((prev) => ({ ...prev, [kind]: nextStatus }));
      if (payload.progress != null) {
        setProgress((prev) => ({ ...prev, [kind]: payload.progress ?? 0 }));
      }
      setProgressInfo((prev) => ({ ...prev, [kind]: payload }));
      setDownloadingKinds((prev) => {
        const shouldDownload = nextStatus === 'downloading';
        if (prev.has(kind) === shouldDownload) return prev;
        const next = new Set(prev);
        if (shouldDownload) next.add(kind);
        else next.delete(kind);
        return next;
      });
    },
    [],
  );

  /** 查询单个模型状态 */
  const refreshStatus = useCallback(
    async (query: LocalModelQuery): Promise<void> => {
      const result = await queryStatus({ data: query });
      if (result?.data) applySnapshot(query.kind, result.data);
    },
    [applySnapshot, queryStatus],
  );

  /** 最新刷新函数引用，供 effect 持有而不依赖 useCallback */
  const refreshRef = useRef(refreshStatus);
  refreshRef.current = refreshStatus;

  /** 最新设置读取函数引用，供挂载 effect 持有 */
  const settingsGetRef = useRef(settingsGet);
  settingsGetRef.current = settingsGet;

  /** 最新语音参数引用，供轮询读取 */
  const voiceRef = useRef({ sttTier, ttsModel });
  voiceRef.current = { sttTier, ttsModel };

  /** 挂载时串行查询四个模型状态 */
  useEffect(() => {
    const queries: LocalModelQuery[] = [
      { kind: 'embedding' },
      { kind: 'ocr' },
      { kind: 'stt', tier: DEFAULT_LOCAL_STT_TIER },
      { kind: 'tts', modelId: DEFAULT_LOCAL_TTS_MODEL },
    ];
    const loadAll = async (): Promise<void> => {
      for (const query of queries) {
        try {
          await refreshRef.current(query);
        } catch {
          // info 初始化失败等待后续操作重新获取
        }
      }
    };
    void loadAll();
  }, []);

  /** 挂载时读取下载源设置 */
  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const result = await settingsGetRef.current({ data: {} });
        setMirrorInput(result?.data?.hfMirror ?? '');
      } catch {
        // info 读取失败保持空值
      }
    };
    void load();
  }, []);

  /** 下载中按固定间隔轮询状态，全部结束后自动停止 */
  useEffect(() => {
    if (downloadingKinds.size === 0) return;
    const timer = window.setInterval(() => {
      const { sttTier: tier, ttsModel: model } = voiceRef.current;
      for (const kind of downloadingKinds) {
        refreshRef.current(buildQuery(kind, tier, model)).catch(() => undefined);
      }
    }, STATUS_POLL_INTERVAL);
    return () => window.clearInterval(timer);
  }, [downloadingKinds, ttsModel, sttTier]);

  /** 操作集合（保存、切换、下载、取消、删除） */
  const actions = useLocalModelActions({
    t,
    sttTier,
    ttsModel,
    mirrorInput,
    setSttTier,
    setTtsModel,
    setMirrorInput,
    setMirrorSaving,
    applySnapshot,
    refreshStatus,
  });

  return {
    statuses,
    progress,
    progressInfo,
    downloadingKinds,
    sttTier,
    ttsModel,
    mirrorInput,
    mirrorSaving,
    setMirrorInput,
    ...actions,
  };
}
