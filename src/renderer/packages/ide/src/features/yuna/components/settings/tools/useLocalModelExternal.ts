// info 本地模型外部目录登记操作
// info 选择目录后交给主进程校验与链接，不复制用户文件

import { useCallback } from 'react';
import { message } from 'antd';
import type { TFunction } from '../../../i18n/types';
import {
  DEFAULT_LOCAL_TTS_MODEL,
  type LocalSttTier,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import { useYunaWindowPick } from '../../../apis/filee';
import { buildQuery } from './localModelsModel';
import {
  useLocalModelClearExternal,
  useLocalModelImport,
} from './localModelsApi';
import type { TtsModelChoice } from '../../../utils/ttsEngineSettings';
import type {
  LocalModelKind,
  LocalModelQuery,
  LocalModelStatusPayload,
} from './localModels.types';

/** 外部目录操作入参 */
export interface LocalModelExternalInput {
  /** 翻译函数 */
  t: TFunction;
  /** 当前 STT 档位 */
  sttTier: LocalSttTier;
  /** 当前 TTS 模型 */
  ttsModel: TtsModelChoice;
  /** 应用状态快照 */
  applySnapshot: (kind: LocalModelKind, payload: LocalModelStatusPayload) => void;
  /** 刷新单个模型状态 */
  refreshStatus: (query: LocalModelQuery) => Promise<void>;
}

/** 外部目录操作集合 */
export interface LocalModelExternalActions {
  /** 选择并登记外部目录 */
  importExternal: (kind: LocalModelKind) => Promise<void>;
  /** 清除外部目录登记（不删除用户目录） */
  clearExternal: (kind: LocalModelKind) => Promise<void>;
}

/** 解析查询参数（Edge 选择不影响其他类型） */
function resolveQuery(
  kind: LocalModelKind,
  sttTier: LocalSttTier,
  ttsModel: TtsModelChoice,
): LocalModelQuery {
  if (kind === 'tts' && ttsModel === 'edge') {
    return { kind, modelId: DEFAULT_LOCAL_TTS_MODEL };
  }
  return buildQuery(kind, sttTier, ttsModel === 'edge' ? DEFAULT_LOCAL_TTS_MODEL : ttsModel);
}

/** 本地模型外部目录操作 Hook */
export function useLocalModelExternal(input: LocalModelExternalInput): LocalModelExternalActions {
  const { t, sttTier, ttsModel, applySnapshot, refreshStatus } = input;
  const [, pickDirectory] = useYunaWindowPick();
  const [, importModel] = useLocalModelImport();
  const [, clearModel] = useLocalModelClearExternal();

  /** 选择并登记外部目录 */
  const importExternal = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      if (kind === 'tts' && ttsModel === 'edge') {
        return;
      }
      const picked = await pickDirectory({
        data: { mode: 'open', kind: 'directory', title: t('settings.localModels.externalPickTitle') },
      });
      const dir = picked.data?.path;
      if (!picked.data?.ok || !dir) {
        return;
      }
      const query = resolveQuery(kind, sttTier, ttsModel);
      try {
        const result = await importModel({ data: { ...query, dir } });
        const payload = result.data;
        if (!payload?.ok) {
          const missing = payload?.missing?.length
            ? t('settings.localModels.externalMissing', { files: payload.missing.join('、') })
            : payload?.error ?? t('settings.localModels.externalImportFailed');
          message.error(missing);
          return;
        }
        message.success(t('settings.localModels.externalImportSuccess'));
        applySnapshot(kind, { status: 'ready', progress: 100 });
        await refreshStatus(query).catch(() => undefined);
      } catch {
        message.error(t('settings.localModels.externalImportFailed'));
      }
    },
    [applySnapshot, importModel, pickDirectory, refreshStatus, sttTier, t, ttsModel],
  );

  /** 清除外部目录登记 */
  const clearExternal = useCallback(
    async (kind: LocalModelKind): Promise<void> => {
      const query = resolveQuery(kind, sttTier, ttsModel);
      try {
        await clearModel({ data: query });
        message.success(t('settings.localModels.externalClearSuccess'));
        await refreshStatus(query).catch(() => undefined);
      } catch {
        message.error(t('settings.localModels.externalClearFailed'));
      }
    },
    [clearModel, refreshStatus, sttTier, t, ttsModel],
  );

  return { importExternal, clearExternal };
}
