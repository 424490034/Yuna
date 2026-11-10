// info 本地模型操作集合
// info 提供下载源保存、语音参数切换、下载、取消与删除动作

import { useCallback } from 'react';
import { message } from 'antd';
import type { TFunction } from '../../../i18n/types';
import {
  DEFAULT_LOCAL_TTS_MODEL,
  type LocalSttTier,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import {
  useLocalModelCancel,
  useLocalModelDownload,
  useLocalModelRemove,
  useLocalModelReset,
  useLocalModelSettingsSave,
} from './localModelsApi';
import { buildQuery } from './localModelsModel';
import type { TtsModelChoice } from '../../../utils/ttsEngineSettings';
import type {
  LocalModelKind,
  LocalModelQuery,
  LocalModelStatusPayload,
} from './localModels.types';

/** 操作 Hook 入参 */
export interface LocalModelActionsInput {
  /** 翻译函数 */
  t: TFunction;
  /** STT 档位 */
  sttTier: LocalSttTier;
  /** TTS 模型（本地模型或 Edge 在线） */
  ttsModel: TtsModelChoice;
  /** 持久化 TTS 引擎选择 */
  persistTtsChoice: (choice: TtsModelChoice) => Promise<void>;
  /** 下载源输入值 */
  mirrorInput: string;
  /** 更新 STT 档位 */
  setSttTier: (tier: LocalSttTier) => void;
  /** 更新 TTS 模型 */
  setTtsModel: (model: TtsModelChoice) => void;
  /** 更新下载源输入 */
  setMirrorInput: (value: string) => void;
  /** 更新下载源保存态 */
  setMirrorSaving: (saving: boolean) => void;
  /** 应用状态快照 */
  applySnapshot: (kind: LocalModelKind, payload: LocalModelStatusPayload) => void;
  /** 查询单个模型状态 */
  refreshStatus: (query: LocalModelQuery) => Promise<void>;
}

/** 本地模型操作集合 */
export interface LocalModelActions {
  /** 保存下载源 */
  saveMirror: () => Promise<void>;
  /** 切换 STT 档位 */
  changeSttTier: (tier: LocalSttTier) => Promise<void>;
  /** 切换 TTS 模型（本地模型或 Edge 在线） */
  changeTtsModel: (model: TtsModelChoice) => Promise<void>;
  /** 下载模型 */
  download: (kind: LocalModelKind) => Promise<void>;
  /** 取消下载 */
  cancel: (kind: LocalModelKind) => Promise<void>;
  /** 删除模型 */
  remove: (kind: LocalModelKind) => Promise<void>;
  /** 手动重置（中断下载并清理残留） */
  reset: (kind: LocalModelKind) => Promise<void>;
}

/** 本地模型操作 Hook */
export function useLocalModelActions(input: LocalModelActionsInput): LocalModelActions {
  const {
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
  } = input;

  const [, downloadModel] = useLocalModelDownload();
  const [, cancelDownload] = useLocalModelCancel();
  const [, removeModel] = useLocalModelRemove();
  const [, resetModel] = useLocalModelReset();
  const [, settingsSave] = useLocalModelSettingsSave();

  /** 保存下载源 */
  const saveMirror = useCallback(async (): Promise<void> => {
    setMirrorSaving(true);
    try {
      const result = await settingsSave({ data: { hfMirror: mirrorInput } });
      setMirrorInput(result?.data?.hfMirror ?? '');
      message.success(t('settings.localModels.mirrorSaved'));
    } catch {
      message.error(t('settings.localModels.mirrorSaveFailed'));
    } finally {
      setMirrorSaving(false);
    }
  }, [mirrorInput, settingsSave, setMirrorInput, setMirrorSaving, t]);

  /** 切换 STT 档位并立即查询状态 */
  const changeSttTier = useCallback(
    async (tier: LocalSttTier): Promise<void> => {
      setSttTier(tier);
      try {
        await refreshStatus({ kind: 'stt', tier });
      } catch {
        message.error(t('settings.localModels.statusQueryFailed'));
      }
    },
    [refreshStatus, setSttTier, t],
  );

  /** 切换 TTS 模型：Edge 走在线态，本地模型查询下载状态；持久化失败回滚选择 */
  const changeTtsModel = useCallback(
    async (model: TtsModelChoice): Promise<void> => {
      /** 持久化失败时恢复上一次选择与状态 */
      const rollback = async (): Promise<void> => {
        setTtsModel(ttsModel);
        if (ttsModel === 'edge') {
          applySnapshot('tts', { status: 'online', progress: 100 });
        } else {
          await refreshStatus({ kind: 'tts', modelId: ttsModel }).catch(() => undefined);
        }
        message.error(t('settings.localModels.engineSaveFailed'));
      };
      setTtsModel(model);
      if (model === 'edge') {
        applySnapshot('tts', { status: 'online', progress: 100 });
        try {
          await persistTtsChoice('edge');
        } catch {
          await rollback();
        }
        return;
      }
      try {
        await persistTtsChoice(model);
      } catch {
        await rollback();
        return;
      }
      try {
        await refreshStatus({ kind: 'tts', modelId: model });
      } catch {
        message.error(t('settings.localModels.statusQueryFailed'));
      }
    },
    [applySnapshot, persistTtsChoice, refreshStatus, setTtsModel, t, ttsModel],
  );

  /** 下载模型 */
  const download = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      // info Edge 在线模型无需下载
      if (kind === 'tts' && ttsModel === 'edge') {
        return;
      }
      /** 非 tts 场景的兜底模型（Edge 选择不影响 STT/其他类型查询） */
      const localModel = ttsModel === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : ttsModel;
      applySnapshot(kind, { status: 'downloading', progress: 0 });
      try {
        const result = await downloadModel({ data: buildQuery(kind, sttTier, localModel) });
        if (result?.data) applySnapshot(kind, result.data);
      } catch {
        message.error(t('settings.localModels.downloadFailed'));
        await refreshStatus(buildQuery(kind, sttTier, localModel)).catch(() => undefined);
      }
    },
    [applySnapshot, downloadModel, refreshStatus, sttTier, t, ttsModel],
  );

  /** 取消下载 */
  const cancel = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      if (kind === 'tts' && ttsModel === 'edge') {
        return;
      }
      const localModel = ttsModel === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : ttsModel;
      try {
        await cancelDownload({ data: buildQuery(kind, sttTier, localModel) });
        await refreshStatus(buildQuery(kind, sttTier, localModel));
      } catch {
        message.error(t('settings.localModels.cancelFailed'));
      }
    },
    [cancelDownload, refreshStatus, sttTier, t, ttsModel],
  );

  /** 删除模型 */
  const remove = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      if (kind === 'tts' && ttsModel === 'edge') {
        return;
      }
      const localModel = ttsModel === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : ttsModel;
      try {
        const result = await removeModel({ data: buildQuery(kind, sttTier, localModel) });
        if (result?.data?.removed === false) {
          message.warning(t('settings.localModels.removeBlocked'));
        } else {
          message.success(t('settings.localModels.removeSuccess'));
        }
        await refreshStatus(buildQuery(kind, sttTier, localModel));
      } catch {
        message.error(t('settings.localModels.removeFailed'));
      }
    },
    [refreshStatus, removeModel, sttTier, t, ttsModel],
  );

  /** 手动重置：清空残留/中断卡死下载并回到未下载态 */
  const reset = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      if (kind === 'tts' && ttsModel === 'edge') {
        return;
      }
      const localModel = ttsModel === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : ttsModel;
      try {
        const result = await resetModel({ data: buildQuery(kind, sttTier, localModel) });
        if (result?.data) {
          applySnapshot(kind, result.data);
        }
        message.success(t('settings.localModels.resetSuccess'));
        await refreshStatus(buildQuery(kind, sttTier, localModel));
      } catch {
        message.error(t('settings.localModels.resetFailed'));
      }
    },
    [applySnapshot, refreshStatus, resetModel, sttTier, t, ttsModel],
  );

  return { saveMirror, changeSttTier, changeTtsModel, download, cancel, remove, reset };
}
