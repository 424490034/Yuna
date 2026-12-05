// info GPT-SoVITS 快捷语音生成卡：粘贴文本 → 切句合成拼接 → 试听与打开目录

import { useCallback, useMemo, useState } from 'react';
import { Button, Input, Select } from 'antd';
import type {
  GptSovitsQuickSynthResult,
  GptSovitsStatusPayload,
} from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';

/** 快捷生成卡入参 */
export interface GptSovitsQuickCardProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 生成语音 */
  onGenerate: (payload: {
    text: string;
    voiceId: string;
    speed: number;
    outputDir: string;
  }) => Promise<GptSovitsQuickSynthResult>;
  /** 试听生成文件 */
  onPlay: (path: string) => Promise<void>;
  /** 打开生成目录 */
  onOpenDir: (dir: string) => Promise<void>;
  /** 保存输出目录到配置 */
  onSaveDir: (dir: string) => Promise<void>;
  /** 读取文本文件为合成源 */
  onReadText: (path: string) => Promise<{ text: string }>;
}

/** 语速档位选项 */
const SPEED_OPTIONS = [
  { value: 0.5, label: '0.5x' },
  { value: 0.75, label: '0.75x' },
  { value: 1, label: '1x' },
  { value: 1.25, label: '1.25x' },
  { value: 1.5, label: '1.5x' },
  { value: 2, label: '2x' },
];

/**
 * GPT-SoVITS 快捷语音生成卡
 */
export function GptSovitsQuickCard(props: GptSovitsQuickCardProps) {
  const { status, busy, onGenerate, onPlay, onOpenDir, onSaveDir, onReadText } = props;
  const { t } = useI18n();
  const [, pick] = useYunaWindowPick();
  const [outputDir, setOutputDir] = useState(status?.settings.quickOutputDir ?? '');
  const [text, setText] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [speed, setSpeed] = useState(status?.settings.speed ?? 1);
  const [result, setResult] = useState<GptSovitsQuickSynthResult | null>(null);
  const [generating, setGenerating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [importing, setImporting] = useState(false);

  /** 引擎是否已安装 */
  const engineReady = status?.engine.installed === true;
  /** 是否正在生成 */
  const isGenerating = generating || busy === 'quick-synthesize';

  /** 音色下拉选项（默认音色标注） */
  const voiceOptions = useMemo(() => {
    const voices = status?.voices.voices ?? [];
    const defaultId = status?.voices.default ?? '';
    return voices.map((voice) => ({
      value: voice.id,
      label: voice.id === defaultId ? `${voice.label}（${t('settings.gptsovits.voiceInUse')}）` : voice.label,
    }));
  }, [status?.voices.default, status?.voices.voices, t]);

  /** 选择生成目录并持久化 */
  const handlePickDir = useCallback(async () => {
    const picked = await pick({
      data: {
        mode: 'open',
        kind: 'directory',
        title: t('settings.gptsovits.quickOutputPickTitle'),
      },
    });
    const dir = picked.data?.path;
    if (picked.data?.ok && dir) {
      setOutputDir(dir);
      await onSaveDir(dir);
    }
  }, [onSaveDir, pick, t]);

  /** 导入文本文件填入合成文本框 */
  const handleImportText = useCallback(async () => {
    const picked = await pick({
      data: {
        mode: 'open',
        kind: 'file',
        title: t('settings.gptsovits.quickImportTitle'),
        filters: [{ name: 'Text', extensions: ['txt', 'md'] }],
      },
    });
    const filePath = picked.data?.path;
    if (!picked.data?.ok || !filePath) return;
    setImporting(true);
    try {
      const { text: content } = await onReadText(filePath);
      setText(content);
    } finally {
      setImporting(false);
    }
  }, [onReadText, pick, t]);

  /** 生成语音（长文本逐段合成后拼接落盘） */
  const handleGenerate = useCallback(async () => {
    const dir = outputDir || status?.settings.quickOutputDir || '';
    if (!text.trim()) return;
    setGenerating(true);
    try {
      const outcome = await onGenerate({
        text,
        voiceId,
        speed,
        outputDir: dir,
      });
      setResult(outcome);
    } finally {
      setGenerating(false);
    }
  }, [onGenerate, outputDir, speed, status?.settings.quickOutputDir, text, voiceId]);

  /** 试听生成文件 */
  const handlePlay = useCallback(async () => {
    if (!result) return;
    setPlaying(true);
    try {
      await onPlay(result.path);
    } finally {
      setPlaying(false);
    }
  }, [onPlay, result]);

  /** 打开生成目录 */
  const handleOpenDir = useCallback(async () => {
    const dir = outputDir || status?.settings.quickOutputDir || '';
    if (dir) {
      await onOpenDir(dir);
    }
  }, [onOpenDir, outputDir, status?.settings.quickOutputDir]);

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-gptsovits-card-head">
        <div className="ref-settings-agent-card-title">{t('settings.gptsovits.quickTitle')}</div>
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.quickDesc')}</p>
      {!engineReady ? (
        <p className="ref-gptsovits-muted">{t('settings.gptsovits.engineRequired')}</p>
      ) : null}

      <div className="ref-gptsovits-field">
        <span className="ref-settings-git-label">{t('settings.gptsovits.quickOutputDir')}</span>
        <Button size="small" onClick={() => void handlePickDir()}>
          {t('settings.gptsovits.quickOutputPick')}
        </Button>
        <span className="ref-gptsovits-path" title={outputDir}>
          {outputDir || status?.settings.quickOutputDir || t('settings.gptsovits.quickOutputNone')}
        </span>
      </div>

      <label className="ref-gptsovits-field ref-gptsovits-field--stack">
        <span className="ref-settings-git-label">{t('settings.gptsovits.quickText')}</span>
        <div className="ref-gptsovits-field">
          <Button size="small" loading={importing} onClick={() => void handleImportText()}>
            {t('settings.gptsovits.quickImport')}
          </Button>
          <span className="ref-gptsovits-muted">{t('settings.gptsovits.quickImportHint')}</span>
        </div>
        <Input.TextArea
          value={text}
          autoSize={{ minRows: 4, maxRows: 10 }}
          placeholder={t('settings.gptsovits.quickTextPlaceholder')}
          onChange={(event) => setText(event.target.value)}
        />
      </label>

      <div className="ref-gptsovits-grid">
        <label className="ref-gptsovits-field">
          <span className="ref-settings-git-label">{t('settings.gptsovits.quickVoice')}</span>
          <Select
            showSearch
            optionFilterProp="label"
            value={voiceId || undefined}
            options={voiceOptions}
            placeholder={t('settings.gptsovits.quickVoiceDefault')}
            onChange={setVoiceId}
            aria-label={t('settings.gptsovits.quickVoice')}
          />
        </label>
        <label className="ref-gptsovits-field">
          <span className="ref-settings-git-label">{t('settings.gptsovits.quickSpeed')}</span>
          <Select value={speed} options={SPEED_OPTIONS} onChange={setSpeed} />
        </label>
      </div>

      <div className="ref-gptsovits-actions">
        <Button
          type="primary"
          size="small"
          loading={isGenerating}
          disabled={!engineReady || !text.trim()}
          onClick={() => void handleGenerate()}
        >
          {t('settings.gptsovits.quickGenerate')}
        </Button>
        {result ? (
          <>
            <Button size="small" loading={playing} onClick={() => void handlePlay()}>
              {t('settings.gptsovits.quickPlay')}
            </Button>
            <Button size="small" onClick={() => void handleOpenDir()}>
              {t('settings.gptsovits.quickOpenDir')}
            </Button>
          </>
        ) : null}
      </div>
      {isGenerating ? (
        <p className="ref-gptsovits-muted">{t('settings.gptsovits.quickGenerateHint')}</p>
      ) : null}
      {result ? (
        <p className="ref-gptsovits-muted">
          {t('settings.gptsovits.quickDone')
            .replace('{{sentences}}', String(result.sentences))
            .replace('{{duration}}', String(result.durationSec))}
          {' · '}
          {t('settings.gptsovits.quickSaved').replace('{{path}}', result.path)}
        </p>
      ) : null}
    </section>
  );
}
