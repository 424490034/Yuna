/**
 * 通用面板「语音朗读」本地模型字段组
 * 读写链：本组件 → 父组件 settings:set → /ide/settings/rpc → ide-yuna-settings voice 域
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, message } from 'antd';
import {
  normalizeLocalTtsModel,
  type VoiceTtsSettings,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useI18n } from '../../../i18n';
import { useLocalTtsStatus } from '../../../apis/voice';
import { useYunaWindowPick } from '../../../apis/filee';
import { useLocalModelDownload, useLocalModelImport } from '../tools/localModelsApi';
import { useGptSovitsInstalled } from '../tools/gptsovits/useGptSovitsInstalled';
import { VoidSelect } from '../../common/VoidSelect';
import { KokoroVoiceField } from './KokoroVoiceField';
import { FieldRow, FieldLabel, FieldHint } from './generalVoiceSection.styles';

interface GeneralVoiceLocalModelFieldsProps {
  /** 当前语音合成设置 */
  settings: VoiceTtsSettings;
  /** 字段补丁回调（由父组件合并落盘） */
  onPatch: (patch: Partial<VoiceTtsSettings>) => void;
}

/**
 * 本地合成模型字段组
 */
export function GeneralVoiceLocalModelFields({
  settings,
  onPatch,
}: GeneralVoiceLocalModelFieldsProps) {
  const { t } = useI18n();
  const { installed: gptSovitsInstalled } = useGptSovitsInstalled(true);
  const [, queryStatus] = useLocalTtsStatus();
  // info useRequest 返回函数引用不稳定，经 ref 持有避免 effect 重跑
  const queryStatusRef = useRef(queryStatus);
  queryStatusRef.current = queryStatus;
  // info 本地模型是否就绪（null 表示尚未查询或查询失败）
  const [localReady, setLocalReady] = useState<boolean | null>(null);
  const [, pickDirectory] = useYunaWindowPick();
  const [, importModel] = useLocalModelImport();
  const [, downloadModel] = useLocalModelDownload();
  // 下载请求发起中（实际下载在主进程后台继续）
  const [downloadStarting, setDownloadStarting] = useState(false);

  /** 查询本地模型状态（导入后刷新就绪标记） */
  const refreshLocalReady = useCallback(() => {
    queryStatusRef
      .current({ data: { kind: 'tts', modelId: settings.localTtsModel } })
      .then((result) => setLocalReady(result.data?.status === 'ready'))
      .catch(() => setLocalReady(null));
  }, [settings.localTtsModel]);

  // info 查询所选本地模型状态
  useEffect(() => {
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
  }, [settings.localTtsModel]);

  /** 本地模型下拉选项 */
  const localModelOptions = useMemo(
    () => [
      { value: 'mms-en', label: t('settings.general.voiceLocalModelMmsEn') },
      { value: 'piper-zh', label: t('settings.general.voiceLocalModelPiperZh') },
      { value: 'kokoro', label: t('settings.general.voiceLocalModelKokoro') },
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

  /** 发起当前本地模型下载（下载中心可见；GPT-SoVITS 跳转安装页） */
  const handleOpenDownload = useCallback(async () => {
    if (settings.localTtsModel === 'gptsovits') {
      openLocalModels();
      return;
    }
    setDownloadStarting(true);
    try {
      await downloadModel({ data: { kind: 'tts', modelId: settings.localTtsModel } });
      message.success(t('settings.general.voiceLocalModelDownloadStarted'));
      refreshLocalReady();
    } catch {
      message.error(t('settings.general.voiceLocalModelDownloadFailed'));
    } finally {
      setDownloadStarting(false);
    }
  }, [downloadModel, openLocalModels, refreshLocalReady, settings.localTtsModel, t]);

  /** 选择文件夹并登记外部本地模型 */
  const handlePickFolder = useCallback(async () => {
    if (settings.localTtsModel === 'gptsovits' || settings.localTtsModel === 'piper-zh') {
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
      {settings.localTtsModel === 'kokoro' ? (
        <KokoroVoiceField
          id="ref-settings-tts-kokoro-voice"
          value={settings.localTtsVoice}
          onChange={(voice) => onPatch({ localTtsVoice: voice })}
        />
      ) : null}
      <FieldRow>
        <FieldLabel>{t('settings.general.voiceLocalModelActions')}</FieldLabel>
        <div className="ref-settings-inline-actions">
          <Button
            size="small"
            className="ref-settings-inline-btn"
            loading={downloadStarting}
            onClick={() => void handleOpenDownload()}
          >
            {t('settings.general.petVoiceModelDownload')}
          </Button>
          <Button size="small" className="ref-settings-inline-btn" onClick={() => void handlePickFolder()}>
            {t('settings.general.petVoiceModelPickFolder')}
          </Button>
        </div>
        <FieldHint>{t('settings.general.voiceLocalModelActionsHint')}</FieldHint>
      </FieldRow>
    </>
  );
}
