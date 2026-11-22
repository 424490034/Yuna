// info GPT-SoVITS 专属配置区：引擎、音色、训练与可选参数

import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { GptSovitsEngineCard } from './GptSovitsEngineCard';
import { GptSovitsOptionalConfig } from './GptSovitsOptionalConfig';
import { GptSovitsQuickCard } from './GptSovitsQuickCard';
import { GptSovitsTrainCard } from './GptSovitsTrainCard';
import { GptSovitsVoiceListCard } from './GptSovitsVoiceListCard';
import { GptSovitsVoiceSetupCard } from './GptSovitsVoiceSetupCard';
import { useGptSovits } from './useGptSovits';

/**
 * GPT-SoVITS 专属配置区
 */
export function GptSovitsConfigSection() {
  const { t } = useI18n();
  const controller = useGptSovits();
  const [editingId, setEditingId] = useState<string | null>(null);
  /** 正在编辑的音色 */
  const editing = useMemo(
    () => controller.status?.voices.voices.find((voice) => voice.id === editingId) ?? null,
    [controller.status?.voices.voices, editingId],
  );

  /** 保存音色后刷新状态 */
  const handleSaveVoice = useCallback(
    async (input: Record<string, unknown>, id?: string) => {
      if (id) {
        await controller.updateVoice({ ...input, id });
      } else {
        await controller.addVoice(input);
      }
      setEditingId(null);
      await controller.refresh();
    },
    [controller],
  );

  /** 删除音色 */
  const handleRemove = useCallback(
    async (id: string) => {
      await controller.removeVoice(id);
      if (editingId === id) setEditingId(null);
      await controller.refresh();
    },
    [controller, editingId],
  );

  /** 设为默认音色 */
  const handleSetDefault = useCallback(
    async (id: string) => {
      await controller.setDefaultVoice(id);
      await controller.refresh();
    },
    [controller],
  );

  return (
    <div className="ref-gptsovits-section">
      <div className="ref-gptsovits-section-head">
        <div className="ref-settings-agent-card-title">{t('settings.gptsovits.title')}</div>
        <span className="ref-gptsovits-muted">{t('settings.gptsovits.subtitle')}</span>
      </div>
      <GptSovitsEngineCard
        status={controller.status}
        busy={controller.busy}
        onInstall={() => void controller.installEngine()}
        onUseDir={(dir) => void controller.useEngineDir(dir)}
        onUnload={() => void controller.unloadService()}
        onRestart={() => void controller.restartService()}
        onPause={() => void controller.pauseService()}
        onResume={() => void controller.resumeService()}
        onWarmup={() => void controller.warmupService()}
        onRefresh={() => void controller.refresh()}
        onOpenLog={() => void controller.openServiceLog()}
      />
      <GptSovitsVoiceSetupCard
        status={controller.status}
        busy={controller.busy}
        editing={editing}
        onScan={controller.scanWeights}
        onSave={handleSaveVoice}
        onTranscribe={controller.transcribeRef}
        onCancelEdit={() => setEditingId(null)}
      />
      <GptSovitsVoiceListCard
        status={controller.status}
        busy={controller.busy}
        onPreview={(id) => void controller.previewVoice(id)}
        onSetDefault={(id) => void handleSetDefault(id)}
        onEdit={(id) => setEditingId(id)}
        onRemove={(id) => void handleRemove(id)}
      />
      <GptSovitsQuickCard
        status={controller.status}
        busy={controller.busy}
        onGenerate={controller.quickSynthesize}
        onPlay={controller.quickPlay}
        onOpenDir={controller.quickOpenDir}
        onSaveDir={(dir) => controller.saveConfig({ quickOutputDir: dir })}
        onReadText={controller.quickReadText}
      />
      <GptSovitsTrainCard
        busy={controller.busy}
        onStart={controller.trainStart}
        onCancel={controller.trainCancel}
        onStatus={controller.trainStatus}
        onLog={controller.trainLog}
        onDuration={controller.trainDuration}
        onSaveRecording={controller.saveRecording}
        onDone={controller.refresh}
      />
      <GptSovitsOptionalConfig
        status={controller.status}
        busy={controller.busy}
        onSave={(patch) => void controller.saveConfig(patch)}
      />
    </div>
  );
}
