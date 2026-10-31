// info 本地模型页面状态管理
// info 集中处理状态查询、下载、取消、删除与下载源设置
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import {
  useLocalModelStatus,
  useLocalModelDownload,
  useLocalModelCancel,
  useLocalModelRemove,
  useLocalModelReset,
  useLocalModelSettingsGet,
  useLocalModelSettingsSave,
  type LocalModelQuery,
} from '../../../../../apis/aiRuntime/localModel';
import {
  DEFAULT_LOCAL_STT_TIER,
  DEFAULT_LOCAL_TTS_MODEL,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../../../../shared/ide/localVoiceModels';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type { LocalModelKind, LocalModelProgressDetail } from '../types';

// info 构造请求参数，非语音模型保持既有请求体
function buildQuery(
  kind: LocalModelKind,
  sttTier: LocalSttTier,
  ttsModel: LocalTtsModelId,
): LocalModelQuery {
  if (kind === 'stt') return { kind, tier: sttTier };
  if (kind === 'tts') return { kind, modelId: ttsModel };
  return { kind };
}

// info 页面状态与操作
export interface LocalModelManager {
  statuses: Record<string, string>;
  progress: Record<string, number>;
  progressDetail: Record<string, LocalModelProgressDetail>;
  downloadingKinds: Set<string>;
  sttTier: LocalSttTier;
  ttsModel: LocalTtsModelId;
  mirrorInput: string;
  mirrorSaving: boolean;
  setMirrorInput: (value: string) => void;
  saveMirror: () => Promise<void>;
  changeSttTier: (tier: LocalSttTier) => Promise<void>;
  changeTtsModel: (model: LocalTtsModelId) => Promise<void>;
  download: (kind: LocalModelKind) => Promise<void>;
  cancel: (kind: LocalModelKind) => Promise<void>;
  remove: (kind: LocalModelKind) => Promise<void>;
  reset: (kind: LocalModelKind) => Promise<void>;
}

/** 本地模型页面状态管理 */
export function useLocalModelManager(): LocalModelManager {
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [progressDetail, setProgressDetail] = useState<
    Record<string, LocalModelProgressDetail>
  >({});
  const [downloadingKinds, setDownloadingKinds] = useState<Set<string>>(new Set());
  const [sttTier, setSttTier] = useState<LocalSttTier>(DEFAULT_LOCAL_STT_TIER);
  const [ttsModel, setTtsModel] = useState<LocalTtsModelId>(DEFAULT_LOCAL_TTS_MODEL);
  const [mirrorInput, setMirrorInput] = useState('');
  const [mirrorSaving, setMirrorSaving] = useState(false);
  const cancellingRef = useRef<Record<string, boolean>>({});

  const [, queryStatus] = useLocalModelStatus();
  const [, downloadModel] = useLocalModelDownload();
  const [, cancelDownload] = useLocalModelCancel();
  const [, removeModel] = useLocalModelRemove();
  const [, resetModel] = useLocalModelReset();
  const [, settingsGet] = useLocalModelSettingsGet();
  const [, settingsSave] = useLocalModelSettingsSave();

  // info 刷新单个模型状态
  const refreshStatus = useCallback(
    async (query: LocalModelQuery) => {
      try {
        const result = await queryStatus({ data: query });
        const kind = query.kind;
        setStatuses((prev) => ({ ...prev, [kind]: result.data?.status ?? '' }));
        if (result.data?.progress != null) {
          setProgress((prev) => ({ ...prev, [kind]: result.data?.progress ?? 0 }));
        }
        if (result.data?.status === 'downloading') {
          setDownloadingKinds((prev) => new Set(prev).add(kind));
        }
      } catch (error: unknown) {
        const err = error as { code?: string; name?: string };
        if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
        throw error;
      }
    },
    [queryStatus],
  );

  // info 监听 IPC 实时进度
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.LocalModelDownloadProgress,
      (payload: unknown) => {
        const data = payload as {
          model: string;
          status: string;
          percent: number;
          loaded?: number;
          total?: number;
          file?: string;
        };
        setProgress((prev) => ({ ...prev, [data.model]: data.percent }));
        if (data.loaded != null || data.total != null || data.file != null) {
          setProgressDetail((prev) => ({
            ...prev,
            [data.model]: { loaded: data.loaded, total: data.total, file: data.file },
          }));
        }
        if (data.status !== 'downloading') {
          if (cancellingRef.current[data.model] && data.status === 'error') return;
          setStatuses((prev) => ({ ...prev, [data.model]: data.status }));
          setDownloadingKinds((prev) => {
            const next = new Set(prev);
            next.delete(data.model);
            return next;
          });
        }
      },
    );
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // info 初始化串行查询四个模型状态
  useEffect(() => {
    const init = async (): Promise<void> => {
      const queries: LocalModelQuery[] = [
        { kind: 'embedding' },
        { kind: 'ocr' },
        { kind: 'stt', tier: DEFAULT_LOCAL_STT_TIER },
        { kind: 'tts', modelId: DEFAULT_LOCAL_TTS_MODEL },
      ];
      for (const query of queries) {
        try {
          await refreshStatus(query);
        } catch {
          // info 初始化失败等待后续操作重新获取
        }
      }
    };
    void init();
  }, [refreshStatus]);

  // info 初始化下载源设置
  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const result = await settingsGet({ data: {} });
        const mirror = result.data?.hfMirror ?? '';
        setMirrorInput(mirror);
      } catch {
        // info 读取失败保持空值
      }
    };
    void load();
  }, [settingsGet]);

  // info 保存下载源
  const saveMirror = useCallback(async (): Promise<void> => {
    setMirrorSaving(true);
    try {
      const result = await settingsSave({ data: { hfMirror: mirrorInput } });
      setMirrorInput(result.data?.hfMirror ?? '');
      message.success('下载源已保存');
    } catch {
      message.error('下载源保存失败，请检查地址格式');
    } finally {
      setMirrorSaving(false);
    }
  }, [mirrorInput, settingsSave]);

  // info 切换 STT 档位并刷新状态
  const changeSttTier = useCallback(
    async (tier: LocalSttTier): Promise<void> => {
      setSttTier(tier);
      await refreshStatus({ kind: 'stt', tier });
    },
    [refreshStatus],
  );

  // info 切换 TTS 模型并刷新状态
  const changeTtsModel = useCallback(
    async (model: LocalTtsModelId): Promise<void> => {
      setTtsModel(model);
      await refreshStatus({ kind: 'tts', modelId: model });
    },
    [refreshStatus],
  );

  // info 下载模型
  const download = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      setDownloadingKinds((prev) => new Set(prev).add(kind));
      setStatuses((prev) => ({ ...prev, [kind]: 'downloading' }));
      setProgress((prev) => ({ ...prev, [kind]: 0 }));
      setProgressDetail((prev) => ({ ...prev, [kind]: {} }));
      try {
        await downloadModel({ data: buildQuery(kind, sttTier, ttsModel) });
      } catch {
        // info 后台下载错误由 IPC 状态事件反馈
      }
    },
    [downloadModel, sttTier, ttsModel],
  );

  // info 取消下载
  const cancel = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      cancellingRef.current[kind] = true;
      try {
        await cancelDownload({ data: buildQuery(kind, sttTier, ttsModel) });
        await refreshStatus(buildQuery(kind, sttTier, ttsModel));
      } finally {
        cancellingRef.current[kind] = false;
      }
    },
    [cancelDownload, refreshStatus, sttTier, ttsModel],
  );

  // info 删除模型
  const remove = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      const result = await removeModel({ data: buildQuery(kind, sttTier, ttsModel) });
      if (result.data?.removed === false) {
        message.warning('该模型正在被知识库引用，无法删除');
      }
      await refreshStatus(buildQuery(kind, sttTier, ttsModel));
    },
    [removeModel, refreshStatus, sttTier, ttsModel],
  );

  // info 手动重置：中断下载并清理残留，供安装异常时恢复
  const reset = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      const result = await resetModel({ data: buildQuery(kind, sttTier, ttsModel) });
      if (result.data) {
        setStatuses((prev) => ({ ...prev, [kind]: result.data?.status ?? prev[kind] }));
      }
      message.success('已完成重置，可重新下载');
      await refreshStatus(buildQuery(kind, sttTier, ttsModel));
    },
    [refreshStatus, resetModel, sttTier, ttsModel],
  );

  return {
    statuses,
    progress,
    progressDetail,
    downloadingKinds,
    sttTier,
    ttsModel,
    mirrorInput,
    mirrorSaving,
    setMirrorInput,
    saveMirror,
    changeSttTier,
    changeTtsModel,
    download,
    cancel,
    remove,
    reset,
  };
}
