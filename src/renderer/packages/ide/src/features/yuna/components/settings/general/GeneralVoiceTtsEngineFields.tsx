/**
 * 通用面板「语音朗读」引擎字段组：合成引擎 + 随引擎切换的音色/模型
 * 读写链：本组件 → 父组件 settings:set → /ide/settings/rpc → ide-yuna-settings voice 域
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, message } from 'antd';
import {
  EDGE_TTS_VOICES,
  normalizeEdgeVoice,
  normalizeLocalTtsModel,
  normalizeVoiceTtsEngine,
  type VoiceTtsEngine,
  type VoiceTtsSettings,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { LOCAL_TTS_MODELS } from '../../../../../../../../../shared/ide/localVoiceModels';
import { useI18n } from '../../../i18n';
import { useLocalTtsStatus } from '../../../apis/voice';
import { useYunaWindowPick } from '../../../apis/filee';
import { useLocalModelImport } from '../tools/localModelsApi';
import { huggingFaceRepoUrl } from '../tools/localModelsDownloadUrls';
import { useGptSovitsInstalled } from '../tools/gptsovits/useGptSovitsInstalled';
import { VoidSelect } from '../../common/VoidSelect';
import { FieldRow, FieldLabel, FieldHint } from './generalVoiceSection.styles';

interface GeneralVoiceTtsEngineFieldsProps {
  /** 当前语音合成设置 */
  settings: VoiceTtsSettings;
  /** 字段补丁回调（由父组件合并落盘） */
  onPatch: (patch: Partial<VoiceTtsSettings>) => void;
}

/**
 * 语音合成引擎字段组
 */
export function GeneralVoiceTtsEngineFields({
  settings,
  onPatch,
}: GeneralVoiceTtsEngineFieldsProps) {
  const { t } = useI18n();
  const { installed: gptSovitsInstalled } = useGptSovitsInstalled(
    settings.ttsEngine === 'local',
  );
  const [, queryStatus] = useLocalTtsStatus();
  // info useRequest 返回函数引用不稳定，经 ref 持有避免 effect 重跑
  const queryStatusRef = useRef(queryStatus);
  queryStatusRef.current = queryStatus;
  // info 本地模型是否就绪（null 表示尚未查询或查询失败）
  const [localReady, setLocalReady] = useState<boolean | null>(null);
  const [, pickDirectory] = useYunaWindowPick();
  const [, importModel] = useLocalModelImport();
  /** 查询本地模型状态（导入后刷新就绪标记） */
  const refreshLocalReady = useCallback(() => {
    queryStatusRef
      .current({ data: { kind: 'tts', modelId: settings.localTtsModel } })
      .then((result) => setLocalReady(result.data?.status === 'ready'))
      .catch(() => setLocalReady(null));
  }, [settings.localTtsModel]);

  // info 本地引擎时查询所选模型状态
  useEffect(() => {
    if (settings.ttsEngine !== 'local') {
      setLocalReady(null);
      return undefined;
    }
    let cancelled = false;
    queryStatusRef
      .current({ data: { kind: 'tts', modelId: settings.localTtsModel } })
      .then((result) => {
        if (!cancelled) {
          setLocalReady(result.data?.status === 'ready');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLocalReady(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [settings.ttsEngine, settings.localTtsModel]);

  /** 引擎下拉选项 */
  const engineOptions = useMemo(
    () => [
      { value: 'system', label: t('settings.general.voiceEngineSystem') },
      { value: 'edge', label: t('settings.general.voiceEngineEdge') },
      { value: 'local', label: t('settings.general.voiceEngineLocal') },
    ],
    [t],
  );

  /** Edge 音色下拉选项 */
  const edgeVoiceOptions = useMemo(
    () => EDGE_TTS_VOICES.map((item) => ({ value: item.value, label: item.label })),
    [],
  );

  /** 本地模型下拉选项 */
  const localModelOptions = useMemo(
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
    ],
    [gptSovitsInstalled, t],
  );

  /** 切换合成引擎 */
  const handleEngineChange = useCallback(
    (value: string) => {
      const ttsEngine: VoiceTtsEngine = normalizeVoiceTtsEngine(value);
      onPatch({ ttsEngine });
    },
    [onPatch],
  );

  /** 切换 Edge 音色 */
  const handleEdgeVoiceChange = useCallback(
    (value: string) => {
      onPatch({ edgeVoice: normalizeEdgeVoice(value) });
    },
    [onPatch],
  );

  /** 切换本地模型 */
  const handleLocalModelChange = useCallback(
    (value: string) => {
      if (value === 'gptsovits' && gptSovitsInstalled !== true) {
        return;
      }
      onPatch({ localTtsModel: normalizeLocalTtsModel(value) });
    },
    [gptSovitsInstalled, onPatch],
  );

  /** 跳转到本地模块 GPT-SoVITS 配置区 */
  const openLocalModels = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('yuna-shell:openSettings', { detail: { nav: 'localModels' } }),
    );
  }, []);

  /** 打开当前本地模型官方下载页 */
  const handleOpenDownload = useCallback(() => {
    if (settings.localTtsModel === 'gptsovits') {
      openLocalModels();
      return;
    }
    const url = huggingFaceRepoUrl(LOCAL_TTS_MODELS[settings.localTtsModel].repo);
    void window.yunaShell?.invoke('shell:openExternalUrl', url).catch(() => undefined);
  }, [openLocalModels, settings.localTtsModel]);

  /** 选择文件夹并登记外部本地模型 */
  const handlePickFolder = useCallback(async () => {
    if (settings.localTtsModel === 'gptsovits') {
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
      const result = await importModel({
        data: { kind: 'tts', modelId: settings.localTtsModel, dir },
      });
      if (!result.data?.ok) {
        const missing = result.data?.missing?.length
          ? t('settings.localModels.externalMissing', { files: result.data.missing.join('、') })
          : result.data?.error ?? t('settings.localModels.externalImportFailed');
        message.error(missing);
        return;
      }
      message.success(t('settings.localModels.externalImportSuccess'));
      refreshLocalReady();
    } catch {
      message.error(t('settings.localModels.externalImportFailed'));
    }
  }, [importModel, openLocalModels, pickDirectory, refreshLocalReady, settings.localTtsModel, t]);

  return (
    <>
      <FieldRow>
        <FieldLabel htmlFor="ref-settings-tts-engine">
          {t('settings.general.voiceEngine')}
        </FieldLabel>
        <VoidSelect
          id="ref-settings-tts-engine"
          ariaLabel={t('settings.general.voiceEngine')}
          value={settings.ttsEngine}
          onChange={handleEngineChange}
          options={engineOptions}
        />
        <FieldHint>{t('settings.general.voiceEngineHint')}</FieldHint>
      </FieldRow>

      {settings.ttsEngine === 'edge' ? (
        <FieldRow>
          <FieldLabel htmlFor="ref-settings-tts-edge-voice">
            {t('settings.general.voiceEdgeVoice')}
          </FieldLabel>
          <VoidSelect
            id="ref-settings-tts-edge-voice"
            ariaLabel={t('settings.general.voiceEdgeVoice')}
            value={settings.edgeVoice}
            onChange={handleEdgeVoiceChange}
            options={edgeVoiceOptions}
          />
          <FieldHint>{t('settings.general.voiceEdgeVoiceHint')}</FieldHint>
        </FieldRow>
      ) : null}

      {settings.ttsEngine === 'local' ? (
        <>
          <FieldRow>
            <FieldLabel htmlFor="ref-settings-tts-local-model">
              {t('settings.general.voiceLocalModel')}
            </FieldLabel>
            <VoidSelect
              id="ref-settings-tts-local-model"
              ariaLabel={t('settings.general.voiceLocalModel')}
              value={settings.localTtsModel}
              onChange={handleLocalModelChange}
              options={localModelOptions}
            />
            <FieldHint>
              {localReady === false
                ? t('settings.general.voiceLocalModelNotReady')
                : t('settings.general.voiceLocalModelHint')}
            </FieldHint>
          </FieldRow>
          <FieldRow>
            <FieldLabel>{t('settings.general.voiceLocalModelActions')}</FieldLabel>
            <div className="ref-settings-inline-actions">
              <Button size="small" className="ref-settings-inline-btn" onClick={handleOpenDownload}>
                {t('settings.general.petVoiceModelDownload')}
              </Button>
              <Button size="small" className="ref-settings-inline-btn" onClick={() => void handlePickFolder()}>
                {t('settings.general.petVoiceModelPickFolder')}
              </Button>
            </div>
            <FieldHint>{t('settings.general.voiceLocalModelActionsHint')}</FieldHint>
          </FieldRow>
        </>
      ) : null}
    </>
  );
}
