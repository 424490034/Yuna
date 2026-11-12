/**
 * 桌宠语音模型快捷操作：展示当前朗读引擎状态，提供自行下载与文件夹导入。
 */

import { useCallback, useMemo, useState } from 'react';
import { message } from 'antd';
import {
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_TTS_MODELS,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import { normalizeLocalTtsModel } from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { usePetVoiceStatus } from '../../../apis/petSettings';
import { useYunaWindowPick } from '../../../apis/filee';
import { useI18n } from '../../../i18n';
import { useLocalModelImport } from '../tools/localModelsApi';
import { huggingFaceRepoUrl } from '../tools/localModelsDownloadUrls';
import { useGptSovitsInstalled } from '../tools/gptsovits/useGptSovitsInstalled';
import { persistTtsModelChoice, type TtsModelChoice } from '../../../utils/ttsEngineSettings';
import { VoidSelect } from '../../common/VoidSelect';
import {
  ActionsRow,
  FieldHint,
  GroupTitle,
  SecondaryButton,
} from './generalPetSection.styles';

/** GPT-SoVITS 官方发布页 */
const GPTSOVITS_DOWNLOAD_URL = 'https://github.com/RVC-Boss/GPT-SoVITS/releases';

/** 快捷操作入参 */
export interface PetVoiceModelActionsProps {
  /** 语音播报总开关（关闭时不展示） */
  enabled: boolean;
}

/**
 * 桌宠语音模型快捷操作
 */
export function PetVoiceModelActions({ enabled }: PetVoiceModelActionsProps) {
  const { t } = useI18n();
  const [statusRes, refetchStatus] = usePetVoiceStatus();
  const [, pickDirectory] = useYunaWindowPick();
  const [, importModel] = useLocalModelImport();
  /** 当前朗读能力状态 */
  const tts = statusRes?.data?.tts;
  /** GPT-SoVITS 引擎是否已安装 */
  const { installed: gptSovitsInstalled } = useGptSovitsInstalled(
    enabled && tts?.engine === 'local',
  );
  /** 当前本地合成模型 */
  const modelId = normalizeLocalTtsModel(tts?.model ?? DEFAULT_LOCAL_TTS_MODEL);
  /** 模型切换中 */
  const [switching, setSwitching] = useState(false);
  /** 可选的朗读模型 */
  const modelOptions = useMemo(
    () => [
      { value: 'mms-en', label: t('settings.general.voiceLocalModelMmsEn') },
      {
        value: 'gptsovits',
        label: `${t('settings.general.voiceLocalModelGptSovits')}${
          gptSovitsInstalled === false
            ? t('settings.localModels.gptNotInstalledSuffix')
            : ''
        }`,
        disabled: gptSovitsInstalled !== true,
      },
      { value: 'edge', label: t('settings.general.voiceEngineEdge') },
    ],
    [gptSovitsInstalled, t],
  );

  /** 切换朗读模型并刷新状态 */
  const handleModelChange = useCallback(
    async (value: string) => {
      if (value === 'gptsovits' && gptSovitsInstalled !== true) {
        return;
      }
      const shell = window.yunaShell;
      if (!shell) return;
      setSwitching(true);
      try {
        await persistTtsModelChoice(shell, value as TtsModelChoice);
        await refetchStatus().catch(() => undefined);
      } finally {
        setSwitching(false);
      }
    },
    [gptSovitsInstalled, refetchStatus],
  );

  /** 官方下载页（按模型区分） */
  const downloadUrl = useMemo(() => {
    if (modelId === 'gptsovits') {
      return GPTSOVITS_DOWNLOAD_URL;
    }
    const spec = LOCAL_TTS_MODELS[modelId] ?? LOCAL_TTS_MODELS[DEFAULT_LOCAL_TTS_MODEL];
    return huggingFaceRepoUrl(spec.repo);
  }, [modelId]);

  /** 跳转到本地模块 GPT-SoVITS 配置区 */
  const openLocalModels = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'localModels' } }),
    );
  }, []);

  /** 打开下载页 */
  const handleOpenDownload = useCallback(() => {
    if (modelId === 'gptsovits') {
      openLocalModels();
      return;
    }
    void window.yunaShell?.invoke('shell:openExternalUrl', downloadUrl).catch(() => undefined);
  }, [downloadUrl, modelId, openLocalModels]);

  /** 选择文件夹并登记外部 TTS 模型 */
  const handlePickFolder = useCallback(async () => {
    if (modelId === 'gptsovits') {
      openLocalModels();
      return;
    }
    const picked = await pickDirectory({
      data: { mode: 'open', kind: 'directory', title: t('settings.localModels.externalPickTitle') },
    });
    const dir = picked.data?.path;
    if (!picked.data?.ok || !dir) {
      return;
    }
    try {
      const result = await importModel({ data: { kind: 'tts', modelId, dir } });
      if (!result.data?.ok) {
        const missing = result.data?.missing?.length
          ? t('settings.localModels.externalMissing', { files: result.data.missing.join('、') })
          : result.data?.error ?? t('settings.localModels.externalImportFailed');
        message.error(missing);
        return;
      }
      message.success(t('settings.localModels.externalImportSuccess'));
      await refetchStatus().catch(() => undefined);
    } catch {
      message.error(t('settings.localModels.externalImportFailed'));
    }
  }, [importModel, modelId, openLocalModels, pickDirectory, refetchStatus, t]);

  if (!enabled || tts?.engine !== 'local') {
    return null;
  }

  /** 本地模型是否可用 */
  const ready = tts.ok === true;

  return (
    <>
      <GroupTitle>{t('settings.general.petVoiceModelGroup')}</GroupTitle>
      <div className="ref-settings-git-field">
        <span className="ref-settings-git-label">{t('settings.general.petVoiceModelSelect')}</span>
        <VoidSelect
          ariaLabel={t('settings.general.petVoiceModelSelect')}
          value={modelId}
          onChange={(value) => void handleModelChange(value)}
          options={modelOptions}
          disabled={switching}
        />
      </div>
      <FieldHint>
        {ready
          ? t('settings.general.petVoiceModelReady')
          : t('settings.general.petVoiceModelFallback')}
      </FieldHint>
      <ActionsRow>
        <SecondaryButton type="button" onClick={handleOpenDownload}>
          {t('settings.general.petVoiceModelDownload')}
        </SecondaryButton>
        <SecondaryButton type="button" onClick={() => void handlePickFolder()}>
          {t('settings.general.petVoiceModelPickFolder')}
        </SecondaryButton>
      </ActionsRow>
    </>
  );
}
