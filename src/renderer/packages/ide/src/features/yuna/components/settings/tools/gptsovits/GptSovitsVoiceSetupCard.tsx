// info GPT-SoVITS 音色配置卡：扫描训练产物、选择双权重与参考音频

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, message } from 'antd';
import type {
  GptSovitsStatusPayload,
  GptSovitsVoice,
  GptSovitsWeightsScan,
} from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';

/** 语言选项 */
const LANGUAGE_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
];

/** 音色配置卡入参 */
export interface GptSovitsVoiceSetupCardProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 正在编辑的音色 */
  editing: GptSovitsVoice | null;
  /** 扫描权重 */
  onScan: (dir: string) => Promise<GptSovitsWeightsScan>;
  /** 保存音色 */
  onSave: (input: Record<string, unknown>, id?: string) => Promise<void>;
  /** 识别参考音频台词 */
  onTranscribe: (path: string) => Promise<{ text: string; engine: 'local' | 'cloud' }>;
  /** 取消编辑 */
  onCancelEdit: () => void;
}

/** 文件名 */
const baseName = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath;

/**
 * GPT-SoVITS 音色配置卡
 */
export function GptSovitsVoiceSetupCard(props: GptSovitsVoiceSetupCardProps) {
  const { status, busy, editing, onScan, onSave, onTranscribe, onCancelEdit } = props;
  const { t } = useI18n();
  const [, pick] = useYunaWindowPick();
  const [weightsDir, setWeightsDir] = useState('');
  const [scan, setScan] = useState<GptSovitsWeightsScan>({ ckpt: [], pth: [] });
  const [label, setLabel] = useState('');
  const [gpt, setGpt] = useState('');
  const [sovits, setSovits] = useState('');
  const [refAudio, setRefAudio] = useState('');
  const [promptText, setPromptText] = useState('');
  const [promptLang, setPromptLang] = useState('zh');
  const [textLang, setTextLang] = useState('zh');
  const [transcribing, setTranscribing] = useState(false);

  /** 编辑态回填 */
  useEffect(() => {
    if (!editing) return;
    setLabel(editing.label);
    setGpt(editing.gpt);
    setSovits(editing.sovits);
    setRefAudio(editing.refAudio);
    setPromptText(editing.promptText);
    setPromptLang(editing.promptLang || 'zh');
    setTextLang(editing.textLang || 'zh');
    setScan({ ckpt: [editing.gpt], pth: [editing.sovits] });
    setWeightsDir('');
  }, [editing]);

  /** 清空表单 */
  const resetForm = useCallback(() => {
    setLabel('');
    setGpt('');
    setSovits('');
    setRefAudio('');
    setPromptText('');
    setPromptLang('zh');
    setTextLang('zh');
    setScan({ ckpt: [], pth: [] });
    setWeightsDir('');
  }, []);

  /** 选择训练产物目录并扫描 */
  const handleScan = useCallback(async () => {
    const picked = await pick({
      data: {
        mode: 'open',
        kind: 'directory',
        title: t('settings.gptsovits.weightsPickTitle'),
      },
    });
    const dir = picked.data?.path;
    if (!picked.data?.ok || !dir) return;
    const result = await onScan(dir);
    setWeightsDir(dir);
    setScan(result);
    setGpt(result.ckpt.length === 1 ? result.ckpt[0] : '');
    setSovits(result.pth.length === 1 ? result.pth[0] : '');
  }, [onScan, pick, t]);

  /** 选择参考音频 */
  const handlePickRef = useCallback(async () => {
    const picked = await pick({
      data: {
        mode: 'open',
        kind: 'file',
        title: t('settings.gptsovits.refAudioPickTitle'),
        filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg'] }],
      },
    });
    const file = picked.data?.path;
    if (picked.data?.ok && file) {
      setRefAudio(file);
    }
  }, [pick, t]);

  /** 识别参考音频并填入台词 */
  const handleTranscribe = useCallback(async () => {
    if (!refAudio) {
      message.warning(t('settings.gptsovits.refAudioNone'));
      return;
    }
    setTranscribing(true);
    try {
      const result = await onTranscribe(refAudio);
      if (!result.text.trim()) {
        message.warning(t('settings.gptsovits.transcribeEmpty'));
        return;
      }
      setPromptText(result.text);
      message.success(t('settings.gptsovits.transcribeDone'));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('settings.gptsovits.actionFailed'));
    } finally {
      setTranscribing(false);
    }
  }, [onTranscribe, refAudio, t]);

  /** 保存音色 */
  const handleSave = useCallback(async () => {
    const input = {
      label: label.trim() || (gpt ? baseName(gpt).replace(/\.[^.]+$/, '') : ''),
      gpt,
      sovits,
      refAudio,
      promptText,
      promptLang,
      textLang,
    };
    await onSave(input, editing?.id);
    resetForm();
  }, [editing?.id, gpt, label, onSave, promptLang, promptText, refAudio, resetForm, sovits, textLang]);

  /** 权重下拉选项 */
  const gptOptions = useMemo(
    () => scan.ckpt.map((item) => ({ value: item, label: baseName(item) })),
    [scan.ckpt],
  );
  const sovitsOptions = useMemo(
    () => scan.pth.map((item) => ({ value: item, label: baseName(item) })),
    [scan.pth],
  );

  /** 必填是否齐全 */
  const complete = Boolean(gpt && sovits && refAudio && promptText.trim());
  /** 是否已有引擎 */
  const engineReady = status?.engine.installed === true;

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-gptsovits-card-head">
        <div className="ref-settings-agent-card-title">
          {editing ? t('settings.gptsovits.voiceEdit') : t('settings.gptsovits.voiceAdd')}
        </div>
        {editing ? (
          <Button size="small" onClick={onCancelEdit}>
            {t('settings.gptsovits.cancelEdit')}
          </Button>
        ) : null}
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.voiceDesc')}</p>
      {!engineReady ? (
        <p className="ref-gptsovits-muted">{t('settings.gptsovits.engineRequired')}</p>
      ) : null}

      <div className="ref-gptsovits-field">
        <span className="ref-settings-git-label">{t('settings.gptsovits.weightsChoose')}</span>
        <Button size="small" loading={busy === 'scan-weights'} onClick={() => void handleScan()}>
          {t('settings.gptsovits.weightsButton')}
        </Button>
        <span className="ref-gptsovits-path" title={weightsDir}>
          {weightsDir || t('settings.gptsovits.weightsNone')}
        </span>
      </div>
      <div className="ref-gptsovits-grid">
        <label className="ref-gptsovits-field">
          <span className="ref-settings-git-label">{t('settings.gptsovits.gptWeight')}</span>
          <Select
            value={gpt || undefined}
            options={gptOptions}
            placeholder={t('settings.gptsovits.gptWeightPlaceholder')}
            onChange={setGpt}
            aria-label={t('settings.gptsovits.gptWeight')}
          />
        </label>
        <label className="ref-gptsovits-field">
          <span className="ref-settings-git-label">{t('settings.gptsovits.sovitsWeight')}</span>
          <Select
            value={sovits || undefined}
            options={sovitsOptions}
            placeholder={t('settings.gptsovits.sovitsWeightPlaceholder')}
            onChange={setSovits}
            aria-label={t('settings.gptsovits.sovitsWeight')}
          />
        </label>
      </div>

      <div className="ref-gptsovits-field">
        <span className="ref-settings-git-label">{t('settings.gptsovits.refAudio')}</span>
        <Button size="small" onClick={() => void handlePickRef()}>
          {t('settings.gptsovits.refAudioButton')}
        </Button>
        <Button
          size="small"
          loading={transcribing}
          disabled={!refAudio}
          onClick={() => void handleTranscribe()}
        >
          {t('settings.gptsovits.transcribe')}
        </Button>
        <span className="ref-gptsovits-path" title={refAudio}>
          {refAudio ? baseName(refAudio) : t('settings.gptsovits.refAudioNone')}
        </span>
      </div>
      <label className="ref-gptsovits-field ref-gptsovits-field--stack">
        <span className="ref-settings-git-label">{t('settings.gptsovits.promptText')}</span>
        <Input.TextArea
          value={promptText}
          autoSize={{ minRows: 2, maxRows: 4 }}
          placeholder={t('settings.gptsovits.promptPlaceholder')}
          onChange={(event) => setPromptText(event.target.value)}
        />
      </label>
      <div className="ref-gptsovits-grid">
        <label className="ref-gptsovits-field">
          <span className="ref-settings-git-label">{t('settings.gptsovits.promptLang')}</span>
          <Select value={promptLang} options={LANGUAGE_OPTIONS} onChange={setPromptLang} />
        </label>
        <label className="ref-gptsovits-field">
          <span className="ref-settings-git-label">{t('settings.gptsovits.textLang')}</span>
          <Select value={textLang} options={LANGUAGE_OPTIONS} onChange={setTextLang} />
        </label>
      </div>
      <label className="ref-gptsovits-field">
        <span className="ref-settings-git-label">{t('settings.gptsovits.voiceLabel')}</span>
        <Input
          value={label}
          placeholder={t('settings.gptsovits.voiceLabelPlaceholder')}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <div className="ref-gptsovits-actions">
        <Button
          type="primary"
          size="small"
          loading={busy === 'voice-add' || busy === 'voice-update'}
          disabled={!complete || !engineReady}
          onClick={() => void handleSave()}
        >
          {editing ? t('settings.gptsovits.saveVoice') : t('settings.gptsovits.addVoice')}
        </Button>
      </div>
    </section>
  );
}
