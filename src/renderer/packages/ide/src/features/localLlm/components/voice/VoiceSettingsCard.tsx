/**
 * 语音页的设置卡：whisper / TTS 路径与开关。
 */
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Switch } from 'antd';
import type { VoiceSettings } from '../../../../../../../../shared/localLlm/voice';
import { Card, Field, Row } from './voiceWorkspaceStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 设置卡属性
interface VoiceSettingsCardProps {
  settings: VoiceSettings;
  busy: boolean;
  onPatch: (patch: Partial<VoiceSettings>) => void;
  onSave: () => void;
}

// 语音设置卡
export function VoiceSettingsCard(props: VoiceSettingsCardProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const { settings } = props;
  return (
    <Card>
      <strong>{t('llm.语音设置')}</strong>
      <Field>
        <span>{t('llm.whisper-server 路径（留空 = 使用下载的那份）')}</span>
        <Input value={settings.whisperServer} onChange={(event) => props.onPatch({ whisperServer: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.语音识别模型路径（.bin；留空 = 使用下载的那份）')}</span>
        <Input value={settings.whisperModel} onChange={(event) => props.onPatch({ whisperModel: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.语言（auto 或 en / de / zh 等）')}</span>
        <Input value={settings.language} onChange={(event) => props.onPatch({ language: event.target.value })} />
      </Field>
      <Row>
        <span>{t('llm.让 whisper 使用 GPU')}</span>
        <Switch checked={settings.whisperGpu} onChange={(checked) => props.onPatch({ whisperGpu: checked })} />
      </Row>
      <Field>
        <span>{t('llm.TTS 模型路径（.gguf）')}</span>
        <Input value={settings.ttsModel} onChange={(event) => props.onPatch({ ttsModel: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.声学投影 mmproj 路径（.gguf）')}</span>
        <Input value={settings.ttsVocoder} onChange={(event) => props.onPatch({ ttsVocoder: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.朗读 GPU 层数（0 = CPU）')}</span>
        <InputNumber
          min={0}
          max={999}
          value={settings.ttsGpuLayers}
          onChange={(value) => props.onPatch({ ttsGpuLayers: typeof value === 'number' ? value : settings.ttsGpuLayers })}
        />
      </Field>
      <Row>
        <span>{t('llm.新的回复完成后自动朗读')}</span>
        <Switch checked={settings.autoRead} onChange={(checked) => props.onPatch({ autoRead: checked })} />
      </Row>
      <Row>
        <Button type="primary" size="small" loading={props.busy} disabled={props.busy} onClick={props.onSave}>
          {t('llm.保存语音设置')}
        </Button>
      </Row>
    </Card>
  );
}
