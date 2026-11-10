// info 本地模型管理面板
// info 展示四类模型状态与操作，并支持下载源、识别档位与合成模型设置

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Modal } from 'antd';
import {
  AudioOutlined,
  CloudDownloadOutlined,
  InboxOutlined,
  SoundOutlined,
} from '@ant-design/icons';
import { LOCAL_MODEL_DOWNLOAD_URLS, huggingFaceRepoUrl } from './localModelsDownloadUrls';
import { useI18n } from '../../../i18n';
import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
} from '../../../../../../../../../shared/ide/localVoiceModels';
import { LocalModelCard } from './LocalModelCard';
import { LocalModelMirrorSource } from './LocalModelMirrorSource';
import {
  LocalModelSttSelector,
  LocalModelTtsSelector,
} from './LocalModelVoiceSelectors';
import { useLocalModels } from './useLocalModels';
import { GptSovitsConfigSection } from './gptsovits/GptSovitsConfigSection';
import type { LocalModelKind } from './localModels.types';

/** 卡片基础配置 */
interface LocalModelCardMeta {
  /** 模型种类 */
  kind: LocalModelKind;
  /** 标题 */
  title: string;
  /** 描述 */
  description: string;
  /** 体积 */
  size: string;
  /** 图标 */
  icon: ReactNode;
  /** 官方下载页 */
  downloadUrl: string;
}

/** 解析弹窗挂载容器，避免挂载到 body */
function resolveModalContainer(containerEl: HTMLElement | null): HTMLElement | false {
  return containerEl ?? document.getElementById('root') ?? false;
}

/** 本地模型管理面板属性 */
export interface LocalModelsPanelProps {
  /** 渲染进程 shell（用于同步 TTS 引擎设置；null 时仅本地状态） */
  shell?: NonNullable<Window['yunaShell']> | null;
}

/** 本地模型管理面板 */
export function LocalModelsPanel({ shell = null }: LocalModelsPanelProps) {
  const { t } = useI18n();
  const controller = useLocalModels(t, shell);
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);

  /** 根容器回调：定位设置浮层根作为弹窗挂载点 */
  const attachRoot = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    setContainerEl(
      node.closest<HTMLElement>('.ref-settings-root') ?? document.getElementById('root'),
    );
  }, []);

  /** 语音模型体积文案（Edge 在线模型无本地体积） */
  const sttSize = LOCAL_STT_MODELS[controller.sttTier].approxSizeMb;
  const ttsSize =
    controller.ttsModel === 'edge'
      ? null
      : LOCAL_TTS_MODELS[controller.ttsModel].approxSizeMb;
  /** 语音模型官方下载页 */
  const sttDownloadUrl = huggingFaceRepoUrl(LOCAL_STT_MODELS[controller.sttTier].repo);
  const ttsDownloadUrl =
    controller.ttsModel === 'edge'
      ? ''
      : controller.ttsModel === 'gptsovits'
        ? 'https://github.com/RVC-Boss/GPT-SoVITS/releases'
        : huggingFaceRepoUrl(LOCAL_TTS_MODELS[controller.ttsModel].repo);

  /** 四张模型卡片配置 */
  const cards = useMemo<LocalModelCardMeta[]>(
    () => [
      {
        kind: 'embedding',
        title: t('settings.localModels.embedding.name'),
        description: t('settings.localModels.embedding.desc'),
        size: t('settings.localModels.embedding.size'),
        icon: <CloudDownloadOutlined />,
        downloadUrl: LOCAL_MODEL_DOWNLOAD_URLS.embedding,
      },
      {
        kind: 'ocr',
        title: t('settings.localModels.ocr.name'),
        description: t('settings.localModels.ocr.desc'),
        size: t('settings.localModels.ocr.size'),
        icon: <InboxOutlined />,
        downloadUrl: LOCAL_MODEL_DOWNLOAD_URLS.ocr,
      },
      {
        kind: 'stt',
        title: t('settings.localModels.stt.name'),
        description: t('settings.localModels.stt.desc'),
        size: t('settings.localModels.sizeMb', { size: sttSize }),
        icon: <AudioOutlined />,
        downloadUrl: sttDownloadUrl,
      },
      {
        kind: 'tts',
        title: t('settings.localModels.tts.name'),
        description: t('settings.localModels.tts.desc'),
        size:
          ttsSize === null
            ? t('settings.localModels.tts.edgeSize')
            : t('settings.localModels.sizeMb', { size: ttsSize }),
        icon: <SoundOutlined />,
        downloadUrl: ttsDownloadUrl,
      },
    ],
    [sttDownloadUrl, sttSize, t, ttsDownloadUrl, ttsSize],
  );

  /** 使用系统浏览器打开官方下载页 */
  const openExternal = useCallback((url: string) => {
    if (!url) return;
    void window.yunaShell?.invoke('shell:openExternalUrl', url).catch(() => undefined);
  }, []);

  /** 请求删除确认，确认后调用删除接口 */
  const requestRemove = useCallback(
    (kind: LocalModelKind, title: string) => {
      Modal.confirm({
        title: t('settings.localModels.removeConfirmTitle'),
        content: t('settings.localModels.removeConfirmContent', { name: title }),
        okText: t('settings.localModels.removeConfirmOk'),
        cancelText: t('settings.localModels.removeConfirmCancel'),
        okButtonProps: { danger: true },
        getContainer: resolveModalContainer(containerEl),
        onOk: () => controller.remove(kind),
      });
    },
    [containerEl, controller, t],
  );

  /** 请求重置确认，确认后中断下载并清理残留 */
  const requestReset = useCallback(
    (kind: LocalModelKind, title: string) => {
      Modal.confirm({
        title: t('settings.localModels.resetConfirmTitle'),
        content: t('settings.localModels.resetConfirmContent', { name: title }),
        okText: t('settings.localModels.resetConfirmOk'),
        cancelText: t('settings.localModels.removeConfirmCancel'),
        getContainer: resolveModalContainer(containerEl),
        onOk: () => controller.reset(kind),
      });
    },
    [containerEl, controller, t],
  );

  return (
    <div className="ref-settings-panel ref-local-model-panel" ref={attachRoot}>
      <p className="ref-settings-lead">{t('settings.localModels.lead')}</p>

      <LocalModelMirrorSource
        value={controller.mirrorInput}
        saving={controller.mirrorSaving}
        t={t}
        onChange={controller.setMirrorInput}
        onSave={() => void controller.saveMirror()}
      />

      <div className="ref-local-model-list">
        {cards.map((card) => {
          const status = controller.statuses[card.kind];
          const downloading = controller.downloadingKinds.has(card.kind);
          const extra =
            card.kind === 'stt' ? (
              <LocalModelSttSelector
                value={controller.sttTier}
                disabled={downloading}
                t={t}
                onChange={(tier) => void controller.changeSttTier(tier)}
              />
            ) : card.kind === 'tts' ? (
              <LocalModelTtsSelector
                value={controller.ttsModel}
                disabled={downloading || controller.ttsEngineSaving}
                t={t}
                onChange={(model) => void controller.changeTtsModel(model)}
              />
            ) : undefined;

            return (
            <LocalModelCard
              key={card.kind}
              kind={card.kind}
              title={card.title}
              description={card.description}
              size={card.size}
              icon={card.icon}
              status={status}
              progress={controller.progress[card.kind]}
              progressInfo={controller.progressInfo[card.kind]}
              downloading={downloading}
              online={card.kind === 'tts' && controller.ttsModel === 'edge'}
              externalActive={controller.externalKinds[card.kind]}
              externalImportable={!(card.kind === 'tts' && controller.ttsModel === 'gptsovits')}
              extra={extra}
              t={t}
              onOpenDownload={() => openExternal(card.downloadUrl)}
              onImportExternal={() => void controller.importExternal(card.kind)}
              onClearExternal={() => void controller.clearExternal(card.kind)}
              onDownload={() => void controller.download(card.kind)}
              onCancel={() => void controller.cancel(card.kind)}
              onRemove={() => requestRemove(card.kind, card.title)}
              onReset={() => requestReset(card.kind, card.title)}
            />
          );
        })}
      </div>
      {controller.ttsModel === 'gptsovits' ? <GptSovitsConfigSection /> : null}
    </div>
  );
}

export default LocalModelsPanel;
