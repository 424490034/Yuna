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
import {
  persistLocalSttModel,
  persistLocalTtsModel,
  readLocalVoiceModelSelection,
} from '../../../utils/ttsEngineSettings';
import { useLocalModelSettingsGet, useLocalModelStatus } from './localModelsApi';
import {
  INITIAL_PROGRESS,
  INITIAL_PROGRESS_INFO,
  INITIAL_STATUSES,
} from './localModelsModel';
import { useLocalModelActions } from './useLocalModelActions';
import { useLocalModelExternal } from './useLocalModelExternal';
import {
  useLocalModelDownloadFallback,
  useLocalModelProgressEvents,
} from './useLocalModelProgressEvents';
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
    ffmpeg: false,
  });
  const [sttTier, setSttTier] = useState<LocalSttTier>(DEFAULT_LOCAL_STT_TIER);
  const [ttsModel, setTtsModel] = useState<LocalTtsModelId>(DEFAULT_LOCAL_TTS_MODEL);
  const [mirrorInput, setMirrorInput] = useState('');
  const [mirrorSaving, setMirrorSaving] = useState(false);
  const [sttEngineSaving, setSttEngineSaving] = useState(false);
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

  /** 主进程下载进度事件订阅（500ms 合帧落地，替代 800ms 高频轮询） */
  useLocalModelProgressEvents(applySnapshot);

  /** 状态查询串行队列：共享 useRequest 实例并发会互相取消，必须排队执行 */
  const statusQueueRef = useRef<Promise<void>>(Promise.resolve());

  /** 查询单个模型状态（入队串行执行） */
  const refreshStatus = useCallback(
    (query: LocalModelQuery): Promise<void> => {
      const run = statusQueueRef.current.then(async () => {
        const result = await queryStatus({ data: query });
        if (result?.data) applySnapshot(query.kind, result.data);
      });
      statusQueueRef.current = run.catch(() => undefined);
      return run;
    },
    [applySnapshot, queryStatus],
  );

  /** 重新查询全部模型状态（整合包导入/清除后刷新） */
  const refreshAll = useCallback(async (): Promise<void> => {
    const queries: LocalModelQuery[] = [
      { kind: 'embedding' },
      { kind: 'ocr' },
      { kind: 'stt', tier: sttTier },
      { kind: 'ffmpeg' },
      { kind: 'tts', modelId: ttsModel },
    ];
    for (const query of queries) {
      try {
        // info 串行刷新，避免共享请求实例并发互取消
        await refreshStatus(query);
      } catch {
        // info 单项失败不阻塞其余模型
      }
    }
  }, [refreshStatus, sttTier, ttsModel]);

  /** 持久化本地合成模型（只写模型字段，不切换运行时引擎） */
  const persistLocalTts = useCallback(
    async (model: LocalTtsModelId): Promise<void> => {
      if (!shell) {
        return;
      }
      setTtsEngineSaving(true);
      try {
        await persistLocalTtsModel(shell, model);
      } finally {
        setTtsEngineSaving(false);
      }
    },
    [shell],
  );

  /** 持久化本地识别档位（只写档位字段，不切换运行时引擎） */
  const persistLocalStt = useCallback(
    async (tier: LocalSttTier): Promise<void> => {
      if (!shell) {
        return;
      }
      setSttEngineSaving(true);
      try {
        await persistLocalSttModel(shell, tier);
      } finally {
        setSttEngineSaving(false);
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

  /** 挂载时串行查询静态模型状态；语音模型在读取本地选择后再查 */
  useEffect(() => {
    const queries: LocalModelQuery[] = [
      { kind: 'embedding' },
      { kind: 'ocr' },
      // info ffmpeg 运行时与语音链路无关，独立查询安装与来源状态
      { kind: 'ffmpeg' },
      ...(shell
        ? []
        : [
            { kind: 'stt' as const, tier: DEFAULT_LOCAL_STT_TIER },
            { kind: 'tts' as const, modelId: DEFAULT_LOCAL_TTS_MODEL },
          ]),
    ];
    const loadAll = async (): Promise<void> => {
      // info 串行查询：共享 useRequest 实例并发请求会互相取消，导致已下载模型被误判为未下载
      for (const query of queries) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await refreshRef.current(query);
        } catch {
          // info 单个模型初始化失败不影响其余模型，等待后续操作重新获取
        }
      }
    };
    void loadAll();
  }, [shell]);

  /** 挂载时读取本地语音模型选择并按所选档位/模型查询状态 */
  useEffect(() => {
    if (!shell) {
      return undefined;
    }
    let cancelled = false;
    readLocalVoiceModelSelection(shell)
      .then((selection) => {
        if (cancelled) {
          return;
        }
        setSttTier(selection.sttLocalModel);
        setTtsModel(selection.localTtsModel);
        refreshRef.current({ kind: 'stt', tier: selection.sttLocalModel }).catch(() => undefined);
        refreshRef.current({ kind: 'tts', modelId: selection.localTtsModel }).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shell]);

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

  /** 下载中保留低频兜底轮询（进度事件到达即时刷新），全部结束后自动停止 */
  useLocalModelDownloadFallback({
    downloadingKinds,
    sttTier,
    ttsModel,
    refresh: refreshStatus,
  });

  /** 操作集合（保存、切换、下载、取消、删除） */
  const actions = useLocalModelActions({
    t,
    sttTier,
    ttsModel,
    persistLocalTts,
    persistLocalStt,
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
    sttEngineSaving,
    ttsEngineSaving,
    setMirrorInput,
    refreshAll,
    ...actions,
    ...externalActions,
  };
}
