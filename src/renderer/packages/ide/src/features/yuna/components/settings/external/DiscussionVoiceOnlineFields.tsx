/**
 * 「生效配置」在线字段组：stt（协议/Base URL/API Key/模型/语言）与 tts（Base URL/API Key/模型/音色/语速）。
 * 全部受控；复用 VoiceField/VoiceTextInput 压缩标记重复。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

import type { DiscussionSttSettings, DiscussionTtsSettings } from '../../../../../../../../../shared/ide/discussionVoiceSettings';
import { useI18n } from '../../../i18n';

/** stt 字段变更映射 */
export type SttFieldKey = 'baseUrl' | 'apiKey' | 'model' | 'language';

/** tts 字段变更映射 */
export type TtsFieldKey = 'baseUrl' | 'apiKey' | 'model' | 'voice';

/** 字段行属性 */
interface VoiceFieldProps {
  /** 控件 id */
  id: string;
  /** 标签文案 */
  label: string;
  /** 控件 */
  children: ReactNode;
}

/** 字段行（标签 + 控件） */
function VoiceField({ id, label, children }: VoiceFieldProps) {
  return (
    <div className="ref-discussion-voice-field">
      <label className="ref-discussion-voice-label" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** 文本输入属性 */
interface VoiceTextInputProps {
  /** 控件 id */
  id: string;
  /** 当前值 */
  value: string;
  /** 是否密码框 */
  password?: boolean;
  /** 变更回调 */
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

/** 文本/密码输入框 */
function VoiceTextInput({ id, value, password = false, onChange }: VoiceTextInputProps) {
  return (
    <input
      id={id}
      className="ref-discussion-voice-input"
      type={password ? 'password' : 'text'}
      value={value}
      onChange={onChange}
    />
  );
}

/** stt 字段组属性 */
interface SttFieldsProps {
  /** stt 在线配置 */
  stt: DiscussionSttSettings;
  /** stt 字段变更 */
  onChange: (next: DiscussionSttSettings) => void;
}

/**
 * stt 在线字段组
 */
export function DiscussionVoiceSttFields({ stt, onChange }: SttFieldsProps) {
  const { t } = useI18n();

  /** 文本字段快捷变更 */
  const handleField = useCallback(
    (field: SttFieldKey) => (event: ChangeEvent<HTMLInputElement>) => {
      onChange({ ...stt, [field]: event.target.value });
    },
    [stt, onChange],
  );

  /** 协议切换（非法值回落 openai） */
  const handleProtocol = useCallback(
    (value: string) => {
      onChange({ ...stt, protocol: value === 'funasr' ? 'funasr' : 'openai' });
    },
    [stt, onChange],
  );

  /** 协议下拉选项（options 写法） */
  const protocolOptions = [
    { value: 'openai', label: t('settings.externalCalls.discussionVoiceSttProtocolOpenai') },
    { value: 'funasr', label: t('settings.externalCalls.discussionVoiceSttProtocolFunasr') },
  ];

  return (
    <>
      <VoiceField id="ref-discussion-voice-stt-protocol" label={t('settings.externalCalls.discussionVoiceSttProtocol')}>
        <select
          id="ref-discussion-voice-stt-protocol"
          className="ref-settings-native-select"
          aria-label={t('settings.externalCalls.discussionVoiceSttProtocol')}
          value={stt.protocol}
          onChange={(event) => handleProtocol(event.target.value)}
        >
          {protocolOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </VoiceField>
      <VoiceField id="ref-discussion-voice-stt-base-url" label={t('settings.externalCalls.discussionVoiceBaseUrl')}>
        <VoiceTextInput id="ref-discussion-voice-stt-base-url" value={stt.baseUrl} onChange={handleField('baseUrl')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-stt-api-key" label={t('settings.externalCalls.discussionVoiceApiKey')}>
        <VoiceTextInput id="ref-discussion-voice-stt-api-key" password value={stt.apiKey} onChange={handleField('apiKey')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-stt-model" label={t('settings.externalCalls.discussionVoiceModel')}>
        <VoiceTextInput id="ref-discussion-voice-stt-model" value={stt.model} onChange={handleField('model')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-stt-language" label={t('settings.externalCalls.discussionVoiceLanguage')}>
        <VoiceTextInput id="ref-discussion-voice-stt-language" value={stt.language} onChange={handleField('language')} />
      </VoiceField>
    </>
  );
}

/** tts 字段组属性 */
interface TtsFieldsProps {
  /** tts 在线配置 */
  tts: DiscussionTtsSettings;
  /** tts 字段变更 */
  onChange: (next: DiscussionTtsSettings) => void;
}

/**
 * tts 在线字段组
 */
export function DiscussionVoiceTtsFields({ tts, onChange }: TtsFieldsProps) {
  const { t } = useI18n();
  // info 语速输入草稿（允许 "1."、"0." 等临时非法中间态，失焦/步进时才归一化落盘）
  const [speedDraft, setSpeedDraft] = useState(String(tts.speed));
  // info 上一次落盘的语速值（外部变更时同步草稿的依据）
  const committedSpeedRef = useRef(tts.speed);

  // info 外部 settings:get 回显/其他途径变更语速时，同步草稿显示
  useEffect(() => {
    if (tts.speed !== committedSpeedRef.current) {
      committedSpeedRef.current = tts.speed;
      setSpeedDraft(String(tts.speed));
    }
  }, [tts.speed]);

  /** 文本字段快捷变更 */
  const handleField = useCallback(
    (field: TtsFieldKey) => (event: ChangeEvent<HTMLInputElement>) => {
      onChange({ ...tts, [field]: event.target.value });
    },
    [tts, onChange],
  );

  /** 归一化语速草稿并落盘（钳制 0.5~2，非法回落 1） */
  const commitSpeed = useCallback(
    (draft: string) => {
      const raw = Number(draft);
      const speed = draft !== '' && Number.isFinite(raw) ? Math.min(2, Math.max(0.5, raw)) : 1;
      committedSpeedRef.current = speed;
      setSpeedDraft(String(speed));
      onChange({ ...tts, speed });
    },
    [tts, onChange],
  );

  /** 语速编辑期：仅更新草稿字符串原样显示，不打断键入 */
  const handleSpeedDraft = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setSpeedDraft(event.target.value);
  }, []);

  /** 语速失焦：归一化草稿并落盘 */
  const handleSpeedBlur = useCallback(() => {
    commitSpeed(speedDraft);
  }, [commitSpeed, speedDraft]);

  return (
    <>
      <VoiceField id="ref-discussion-voice-tts-base-url" label={t('settings.externalCalls.discussionVoiceBaseUrl')}>
        <VoiceTextInput id="ref-discussion-voice-tts-base-url" value={tts.baseUrl} onChange={handleField('baseUrl')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-tts-api-key" label={t('settings.externalCalls.discussionVoiceApiKey')}>
        <VoiceTextInput id="ref-discussion-voice-tts-api-key" password value={tts.apiKey} onChange={handleField('apiKey')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-tts-model" label={t('settings.externalCalls.discussionVoiceModel')}>
        <VoiceTextInput id="ref-discussion-voice-tts-model" value={tts.model} onChange={handleField('model')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-tts-voice" label={t('settings.externalCalls.discussionVoiceVoice')}>
        <VoiceTextInput id="ref-discussion-voice-tts-voice" value={tts.voice} onChange={handleField('voice')} />
      </VoiceField>
      <VoiceField id="ref-discussion-voice-tts-speed" label={t('settings.externalCalls.discussionVoiceSpeed')}>
        <input
          id="ref-discussion-voice-tts-speed"
          className="ref-discussion-voice-input ref-discussion-voice-input--speed"
          type="number"
          min={0.5}
          max={2}
          step={0.1}
          value={speedDraft}
          onChange={handleSpeedDraft}
          onBlur={handleSpeedBlur}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commitSpeed(speedDraft);
            }
          }}
        />
      </VoiceField>
    </>
  );
}
