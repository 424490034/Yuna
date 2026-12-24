/**
 * 语音页的下载卡：whisper.cpp、识别模型与朗读模型。
 */
import type { ReactElement } from 'react';
import { Button, Select } from 'antd';
import { WHISPER_MODELS, type VoiceGet } from '../../../../../../../../shared/localLlm/voice';
import { Card, Row } from './voiceWorkspaceStyled';

// 下载卡属性
interface VoiceDownloadCardProps {
  busy: boolean;
  whisperFile: string;
  onWhisperFile: (file: string) => void;
  onDownload: (request: VoiceGet, label: string) => void;
  onCancel?: () => void;
}

// 资源下载卡
export function VoiceDownloadCard(props: VoiceDownloadCardProps): ReactElement {
  return (
    <Card>
      <strong>下载</strong>
      <Row>
        <Button
          size="small"
          loading={props.busy}
          disabled={props.busy}
          onClick={() => props.onDownload({ kind: 'whisper-build', gpu: false }, 'whisper.cpp（CPU）')}
        >
          下载 whisper.cpp（CPU）
        </Button>
        <Button
          size="small"
          loading={props.busy}
          disabled={props.busy}
          onClick={() => props.onDownload({ kind: 'whisper-build', gpu: true }, 'whisper.cpp（CUDA）')}
        >
          下载 whisper.cpp（CUDA）
        </Button>
      </Row>
      <Row>
        <Select
          size="small"
          value={props.whisperFile}
          options={WHISPER_MODELS.map((model) => ({ value: model.file, label: model.label }))}
          onChange={(value: string) => props.onWhisperFile(value)}
        />
        <Button
          size="small"
          loading={props.busy}
          disabled={props.busy}
          onClick={() => props.onDownload({ kind: 'whisper-model', file: props.whisperFile }, '语音识别模型')}
        >
          下载语音识别模型
        </Button>
      </Row>
      <Row>
        <Button
          size="small"
          loading={props.busy}
          disabled={props.busy}
          onClick={() => props.onDownload({ kind: 'tts' }, '朗读模型')}
        >
          下载朗读模型（Soprano + 声学投影）
        </Button>
      </Row>
      {props.busy && props.onCancel ? (
        <Row>
          <Button size="small" danger onClick={props.onCancel}>取消下载</Button>
        </Row>
      ) : null}
    </Card>
  );
}
