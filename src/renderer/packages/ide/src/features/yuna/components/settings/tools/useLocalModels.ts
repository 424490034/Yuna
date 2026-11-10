// info 本地模型管理状态与轮询
// info 集中处理状态查询、下载轮询与下载源读取，具体操作交由操作 Hook

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from '../../../i18n/types';
import {
  DEFAULT_LOCAL_STT_TIER,
  DEFAULT_LOCAL_TTS_MODEL,
  type LocalSttTier,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import {
  persistTtsModelChoice,
  readTtsModelChoice,
  type TtsModelChoice,
} from '../../../utils/ttsEngineSettings';
import { useLocalModelSettingsGet, useLocalModelStatus } from './localModelsApi';
import {
  INITIAL_PROGRESS,
  INITIAL_PROGRESS_INFO,
  INITIAL_STATUSES,
  STATUS_POLL_INTERVAL,
  buildQuery,
} from './localModelsModel';
import { useLocalModelActions } from './useLocalModelActions';
import { useLocalModelExternal } from './useLocalModelExternal';
import type {
  LocalModelKind,
  LocalModelsController,
  LocalModelQuery,
  LocalModelStatusPayload,
} from './localModels.types';

/** 本地模型管理状态与操作 Hook */
export function useLocalModels(
  t: TFunction,
  shell: NonNullable<Window['yunaShell']> | null = null,
): LocalModelsController {
  const [statuses, setStatuses] = useState(INITIAL_STATUSES);
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const [progressInfo, setProgressInfo] = useState<Record<LocalModelKind, LocalModelStatusPayload | null>>(
    INITIAL_PROGRESS_INFO,
  );
  const [downloadingKinds, setDownloadingKinds] = useState<Set<LocalModelKind>>(new Set());
  const [externalKinds, setExternalKinds] = useState<Record<LocalModelKind, boolean>>({
    embedding: false,
    ocr: false,
    stt: false,
    tts: false,
  });
  const [sttTier, setSttTier] = useState<LocalSttTier>(DEFAULT_LOCAL_STT_TIER);
  const [ttsModel, setTtsModel] = useState<TtsModelChoice>(DEFAULT_LOCAL_TTS_MODEL);
  const [mirrorInput, setMirrorInput] = useState('');
  const [mirrorSaving, setMirrorSaving] = useState(false);
  const [ttsEngineSaving, setTtsEngineSaving] = useState(false);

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
      if (typeof payload.external === 'boolean') {
        setExternalKinds((prev) => ({ ...prev, [kind]: payload.external === true }));
      }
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

  /** 持久化 TTS 引擎选择（Edge/本地模型切换） */
  const persistTtsChoice = useCallback(
    async (choice: TtsModelChoice): Promise<void> => {
      if (!shell) {
        return;
      }
      setTtsEngineSaving(true);
      try {
        await persistTtsModelChoice(shell, choice);
      } finally {
        setTtsEngineSaving(false);
      }
    },
    [shell],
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
      // info 有 shell 时 TTS 状态由语音引擎选择 effect 查询，避免默认模型覆盖 Edge 在线态
      ...(shell ? [] : [{ kind: 'tts' as const, modelId: DEFAULT_LOCAL_TTS_MODEL }]),
    ];
    const loadAll = async (): Promise<void> => {
      // info 并行查询四个模型状态：串行会显著拉长首次打开面板的等待
      await Promise.all(
        queries.map((query) =>
          refreshRef.current(query).catch(() => {
            // info 初始化失败等待后续操作重新获取
          }),
        ),
      );
    };
    void loadAll();
  }, [shell]);

  /** 挂载时读取语音引擎选择（Edge/本地模型） */
  useEffect(() => {
    if (!shell) {
      return undefined;
    }
    let cancelled = false;
    readTtsModelChoice(shell)
      .then((choice) => {
        if (cancelled) {
          return;
        }
        setTtsModel(choice);
        if (choice === 'edge') {
          applySnapshot('tts', { status: 'online', progress: 100 });
        } else {
          refreshRef.current({ kind: 'tts', modelId: choice }).catch(() => undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [applySnapshot, shell]);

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
      /** Edge 在线模型不参与本地状态查询 */
      const localModel = model === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : model;
      for (const kind of downloadingKinds) {
        refreshRef.current(buildQuery(kind, tier, localModel)).catch(() => undefined);
      }
    }, STATUS_POLL_INTERVAL);
    return () => window.clearInterval(timer);
  }, [downloadingKinds, ttsModel, sttTier]);

  /** 操作集合（保存、切换、下载、取消、删除） */
  const actions = useLocalModelActions({
    t,
    sttTier,
    ttsModel,
    persistTtsChoice,
    mirrorInput,
    setSttTier,
    setTtsModel,
    setMirrorInput,
    setMirrorSaving,
    applySnapshot,
    refreshStatus,
  });

  /** 外部目录登记操作 */
  const externalActions = useLocalModelExternal({
    t,
    sttTier,
    ttsModel,
    applySnapshot,
    refreshStatus,
  });

  return {
    statuses,
    progress,
    progressInfo,
    downloadingKinds,
    externalKinds,
    sttTier,
    ttsModel,
    mirrorInput,
    mirrorSaving,
    ttsEngineSaving,
    setMirrorInput,
    ...actions,
    ...externalActions,
  };
}
