// info GPT-SoVITS 音色新建/编辑抽屉：扫描训练产物、选择双权重与参考音频

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Select, message } from 'antd';
import type {
  GptSovitsStatusPayload,
  GptSovitsVoice,
  GptSovitsWeightsScan,
} from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';

/** 语言选项 */
const LANGUAGE_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
];

/** 音色抽屉入参 */
export interface GptSovitsVoiceDrawerProps {
  /** 是否打开 */
  open: boolean;
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 正在编辑的音色（为空表示新增） */
  editing: GptSovitsVoice | null;
  /** 扫描权重 */
  onScan: (dir: string) => Promise<GptSovitsWeightsScan>;
  /** 保存音色 */
  onSave: (input: Record<string, unknown>, id?: string) => Promise<void>;
  /** 识别参考音频台词 */
  onTranscribe: (path: string) => Promise<{ text: string; engine: 'local' | 'cloud' }>;
  /** 关闭抽屉 */
  onClose: () => void;
}

/** 文件名 */
const baseName = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath;

/**
 * GPT-SoVITS 音色新建/编辑抽屉
 */
export function GptSovitsVoiceDrawer(props: GptSovitsVoiceDrawerProps) {
  const { open, status, busy, editing, onScan, onSave, onTranscribe, onClose } = props;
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
  const [saving, setSaving] = useState(false);
  /** 最新编辑对象引用，仅供打开抽屉时取快照 */
  const editingRef = useRef(editing);
  editingRef.current = editing;
  /** 当前编辑对象 id（新增时为空），用于判定草稿初始化时机 */
  const editingId = editing?.id;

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

  /** 打开抽屉时按编辑对象回填，关闭时复位草稿 */
  useEffect(() => {
    if (!open) {
      resetForm();
      return;
    }
    const current = editingRef.current;
    if (!current) {
      resetForm();
      return;
    }
    setLabel(current.label);
    setGpt(current.gpt);
    setSovits(current.sovits);
    setRefAudio(current.refAudio);
    setPromptText(current.promptText);
    setPromptLang(current.promptLang || 'zh');
    setTextLang(current.textLang || 'zh');
    setScan({ ckpt: [current.gpt], pth: [current.sovits] });
    setWeightsDir('');
    // info 仅在抽屉打开/切换编辑对象时初始化草稿
  }, [open, editingId, resetForm]);

  /** 关闭抽屉并复位草稿 */
  const handleClose = useCallback(() => {
    resetForm();
    onClose();
  }, [onClose, resetForm]);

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
      // info 选择参考音频后默认用文件名（去扩展名）覆盖参考台词
      setPromptText(baseName(file).replace(/\.[^.]+$/, ''));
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

  /** 保存音色并关闭抽屉 */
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
    setSaving(true);
    try {
      await onSave(input, editingId);
      resetForm();
      onClose();
    } catch {
      // info 错误提示由控制器统一处理，抽屉保持打开便于修正
    } finally {
      setSaving(false);
    }
  }, [editingId, gpt, label, onClose, onSave, promptLang, promptText, refAudio, resetForm, sovits, textLang]);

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
    <SettingsOverlayDrawer
      open={open}
      title={editing ? t('settings.gptsovits.voiceEdit') : t('settings.gptsovits.voiceAdd')}
      width={520}
      onClose={handleClose}
    >
      <div className="ref-gptsovits-card">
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
              showSearch
              optionFilterProp="label"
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
              showSearch
              optionFilterProp="label"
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
            loading={saving}
            disabled={!complete || !engineReady || saving}
            onClick={() => void handleSave()}
          >
            {editing ? t('settings.gptsovits.saveVoice') : t('settings.gptsovits.addVoice')}
          </Button>
          <Button size="small" disabled={saving} onClick={handleClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    </SettingsOverlayDrawer>
  );
}
