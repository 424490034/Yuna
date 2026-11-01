// info 本地模型管理页面
// info 展示 Embedding、OCR、语音识别与语音合成模型的下载状态与操作
import React, { useMemo } from 'react';
import styled from 'styled-components';
import {
  AudioOutlined,
  CloudDownloadOutlined,
  InboxOutlined,
  SoundOutlined,
} from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
} from '../../../../../../shared/ide/localVoiceModels';
import { ModelCard } from './components/ModelCard';
import { MirrorSource } from './components/MirrorSource';
import { SttSelector, TtsSelector } from './components/VoiceSelectors';
import { useLocalModelManager } from './hooks/useLocalModelManager';
import type { LocalModelCardConfig, LocalModelKind, LocalModelStatusInfo } from './types';

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  flex-shrink: 0;
`;

const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
  line-height: 1.3;
`;

const Subtitle = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

const ModelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 32px 24px;
  flex: 1;
  overflow-y: auto;
`;

// info 状态标签映射
const STATUS_MAP: Record<string, LocalModelStatusInfo> = {
  not_downloaded: { color: 'default', text: '未下载' },
  downloading: { color: 'processing', text: '下载中' },
  ready: { color: 'success', text: '已就绪' },
  error: { color: 'error', text: '下载失败' },
  unsupported: { color: 'warning', text: '不支持' },
};

// info 基础模型卡片配置
const BASE_MODELS: LocalModelCardConfig[] = [
  {
    kind: 'embedding',
    name: '本地 Embedding 模型',
    description: 'Qwen3-Embedding-0.6B (ONNX)，用于知识库语义检索',
    size: '~614 MB',
    icon: <CloudDownloadOutlined />,
  },
  {
    kind: 'ocr',
    name: '本地 OCR 模型',
    description: 'PaddleOCR PP-OCRv6，用于图片文字识别',
    size: '~132 MB',
    icon: <InboxOutlined />,
  },
];

export const LocalModelPage: React.FC = () => {
  const manager = useLocalModelManager();
  const sttSpec = LOCAL_STT_MODELS[manager.sttTier];
  const ttsSpec = LOCAL_TTS_MODELS[manager.ttsModel];

  // info 语音卡片配置随选择变化
  const voiceModels = useMemo<LocalModelCardConfig[]>(
    () => [
      {
        kind: 'stt',
        name: '语音识别（本地 Whisper）',
        description: '本地麦克风语音转写，支持多语种识别',
        size: `~${sttSpec.approxSizeMb} MB`,
        icon: <AudioOutlined />,
      },
      {
        kind: 'tts',
        name: '语音合成（本地模型）',
        description: '本地文本转语音播放，无需联网',
        size: `~${ttsSpec.approxSizeMb} MB`,
        icon: <SoundOutlined />,
      },
    ],
    [sttSpec.approxSizeMb, ttsSpec.approxSizeMb],
  );

  // info 渲染单张卡片
  const renderCard = (config: LocalModelCardConfig, extra?: React.ReactNode) => {
    const status = manager.statuses[config.kind] ?? 'not_downloaded';
    const isDownloading = status === 'downloading' || manager.downloadingKinds.has(config.kind);
    return (
      <ModelCard
        key={config.kind}
        config={config}
        status={status}
        statusInfo={STATUS_MAP[status] ?? STATUS_MAP.not_downloaded}
        progress={manager.progress[config.kind] ?? 0}
        detail={manager.progressDetail[config.kind]}
        isDownloading={isDownloading}
        extra={extra}
        onDownload={() => void manager.download(config.kind as LocalModelKind)}
        onCancel={() => void manager.cancel(config.kind as LocalModelKind)}
        onRemove={() => void manager.remove(config.kind as LocalModelKind)}
        onReset={() => void manager.reset(config.kind as LocalModelKind)}
      />
    );
  };

  return (
    <Wrapper>
      <Header>
        <TitleSection>
          <Title>本地模型管理</Title>
          <Subtitle>管理本地 Embedding、OCR 与语音模型，首次使用需下载</Subtitle>
        </TitleSection>
      </Header>

      <MirrorSource
        value={manager.mirrorInput}
        onChange={manager.setMirrorInput}
        onSave={() => void manager.saveMirror()}
        saving={manager.mirrorSaving}
      />

      <ModelList>
        {BASE_MODELS.map((config) => renderCard(config))}

        {renderCard(
          voiceModels[0],
          <SttSelector
            value={manager.sttTier}
            disabled={manager.downloadingKinds.has('stt')}
            onChange={(tier) => void manager.changeSttTier(tier)}
          />,
        )}

        {renderCard(
          voiceModels[1],
          <TtsSelector
            value={manager.ttsModel}
            disabled={manager.downloadingKinds.has('tts')}
            onChange={(model) => void manager.changeTtsModel(model)}
          />,
        )}
      </ModelList>
    </Wrapper>
  );
};

export default LocalModelPage;
