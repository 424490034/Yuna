// info GPT-SoVITS 专属配置区：引擎、音色、训练与可选参数

import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { settingsOverlayConfirm } from '../../SettingsOverlayShells';
import { GptSovitsEngineCard } from './GptSovitsEngineCard';
import { GptSovitsOptionalConfig } from './GptSovitsOptionalConfig';
import { GptSovitsQuickCard } from './GptSovitsQuickCard';
import { GptSovitsTrainCard } from './GptSovitsTrainCard';
import { GptSovitsVoiceDrawer } from './GptSovitsVoiceDrawer';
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
  const [voiceDrawerOpen, setVoiceDrawerOpen] = useState(false);
  /** 当前音色列表 */
  const voices = controller.status?.voices.voices;
  /** 正在编辑的音色 */
  const editing = useMemo(
    () => voices?.find((voice) => voice.id === editingId) ?? null,
    [voices, editingId],
  );

  /** 打开新增音色抽屉 */
  const handleAdd = useCallback(() => {
    setEditingId(null);
    setVoiceDrawerOpen(true);
  }, []);

  /** 打开编辑音色抽屉 */
  const handleEdit = useCallback((id: string) => {
    setEditingId(id);
    setVoiceDrawerOpen(true);
  }, []);

  /** 关闭音色抽屉并复位编辑态 */
  const handleCloseDrawer = useCallback(() => {
    setVoiceDrawerOpen(false);
    setEditingId(null);
  }, []);

  /** 保存音色后刷新状态 */
  const handleSaveVoice = useCallback(
    async (input: Record<string, unknown>, id?: string) => {
      if (id) {
        await controller.updateVoice({ ...input, id });
      } else {
        await controller.addVoice(input);
      }
      await controller.refresh();
    },
    [controller],
  );

  /** 删除音色 */
  const handleRemove = useCallback(
    async (id: string) => {
      await controller.removeVoice(id);
      await controller.refresh();
      if (editingId === id) {
        setVoiceDrawerOpen(false);
        setEditingId(null);
      }
    },
    [controller, editingId],
  );

  /** 请求删除音色确认 */
  const handleRequestRemove = useCallback(
    (id: string) => {
      const voice = voices?.find((item) => item.id === id);
      if (!voice) return;
      settingsOverlayConfirm({
        title: t('common.confirmDelete'),
        content: voice.label,
        okText: t('common.delete'),
        cancelText: t('common.cancel'),
        danger: true,
        onOk: () => handleRemove(id),
      });
    },
    [voices, handleRemove, t],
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
      <GptSovitsVoiceSetupCard status={controller.status} onAdd={handleAdd} />
      <GptSovitsVoiceListCard
        status={controller.status}
        busy={controller.busy}
        onPreview={(id) => void controller.previewVoice(id)}
        onSetDefault={(id) => void handleSetDefault(id)}
        onEdit={handleEdit}
        onRemove={handleRequestRemove}
      />
      <GptSovitsVoiceDrawer
        open={voiceDrawerOpen}
        status={controller.status}
        busy={controller.busy}
        editing={editing}
        onScan={controller.scanWeights}
        onSave={handleSaveVoice}
        onTranscribe={controller.transcribeRef}
        onClose={handleCloseDrawer}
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
        onSave={controller.saveConfig}
      />
    </div>
  );
}
