// info GPT-SoVITS 一键训练卡：素材选择、录音、时长预检、训练与日志

import { useState } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import type { GptSovitsTrainStatus } from '../../../../../../../../../../shared/ide/gptsovits';
import { useI18n } from '../../../../i18n';
import { useGptSovitsTraining, type TrainTier } from './useGptSovitsTraining';
import { GptSovitsTrainProgress } from './GptSovitsTrainProgress';

/** 训练卡入参 */
export interface GptSovitsTrainCardProps {
  /** 当前动作 */
  busy: string;
  /** 开始训练 */
  onStart: (payload: Record<string, unknown>) => Promise<void>;
  /** 取消训练 */
  onCancel: () => Promise<void>;
  /** 读取状态 */
  onStatus: () => Promise<GptSovitsTrainStatus>;
  /** 读取日志 */
  onLog: (offset: number, limit: number) => Promise<{ text?: string; offset?: number }>;
  /** 查询素材时长 */
  onDuration: (files: string[]) => Promise<{ seconds: number; files: number; unknown: number; skipped: boolean }>;
  /** 保存录音 */
  onSaveRecording: (dataBase64: string, name: string) => Promise<{ path: string }>;
  /** 训练完成后刷新 */
  onDone: () => Promise<void>;
}

/**
 * GPT-SoVITS 一键训练卡
 */
export function GptSovitsTrainCard(props: GptSovitsTrainCardProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const train = useGptSovitsTraining(props);

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-gptsovits-card-head">
        <div className="ref-settings-agent-card-title">{t('settings.gptsovits.trainTitle')}</div>
        <Button size="small" onClick={() => setOpen((prev) => !prev)}>
          {open ? t('settings.gptsovits.optionalCollapse') : t('settings.gptsovits.optionalExpand')}
        </Button>
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.trainDesc')}</p>
      <GptSovitsTrainProgress
        status={train.status}
        running={train.running}
        forceBusy={train.busy === 'train-start'}
        onForceStart={() => void train.handleStart(true)}
      />
      {open ? (
        <>
          <label className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.trainName')}</span>
            <Input
              value={train.name}
              onChange={(event) => train.setName(event.target.value)}
              disabled={train.running}
            />
          </label>
          <div className="ref-gptsovits-grid">
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.trainTier')}</span>
              <Select
                value={train.tier}
                disabled={train.running}
                onChange={(value) => train.setTier(value as TrainTier)}
                options={[
                  { value: 'fast', label: t('settings.gptsovits.trainTierFast') },
                  { value: 'standard', label: t('settings.gptsovits.trainTierStandard') },
                  { value: 'fine', label: t('settings.gptsovits.trainTierFine') },
                ]}
              />
            </label>
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.trainEpochSovits')}</span>
              <InputNumber
                min={1}
                max={100}
                value={train.s2Epochs}
                disabled={train.running}
                onChange={(value) => train.setS2Epochs(value ?? 8)}
              />
            </label>
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.trainEpochGpt')}</span>
              <InputNumber
                min={1}
                max={100}
                value={train.s1Epochs}
                disabled={train.running}
                onChange={(value) => train.setS1Epochs(value ?? 15)}
              />
            </label>
          </div>
          <div className="ref-gptsovits-field">
            <span className="ref-settings-git-label">{t('settings.gptsovits.trainMedia')}</span>
            <Button size="small" disabled={train.running} onClick={() => void train.handlePickFiles()}>
              {t('settings.gptsovits.trainPick')}
            </Button>
            <Button size="small" disabled={train.running} onClick={() => void train.handlePickDir()}>
              {t('settings.gptsovits.trainPickDir')}
            </Button>
            <Button
              size="small"
              danger={train.recording}
              disabled={train.running}
              onClick={() => void train.toggleRecord()}
            >
              {train.recording
                ? t('settings.gptsovits.trainRecording')
                : t('settings.gptsovits.trainRecord')}
            </Button>
          </div>
          <div
            className={`ref-gptsovits-drop ${train.dragging ? 'is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              train.setDragging(true);
            }}
            onDragLeave={() => train.setDragging(false)}
            onDrop={train.handleDrop}
          >
            {train.dragging
              ? t('settings.gptsovits.trainDropOn')
              : t('settings.gptsovits.trainDrop')}
          </div>
          {train.files.length > 0 ? (
            <ul className="ref-gptsovits-voice-list">
              {train.files.map((file) => (
                <li key={file} className="ref-gptsovits-voice-row">
                  <span className="ref-gptsovits-path" title={file}>
                    {file}
                  </span>
                  {!train.running ? (
                    <Button size="small" danger onClick={() => train.removeFile(file)}>
                      {t('settings.gptsovits.trainRemove')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ref-gptsovits-muted">{t('settings.gptsovits.trainNone')}</p>
          )}
          {train.duration > 0 ? (
            <p className={`ref-gptsovits-muted ${train.durationLow ? 'ref-gptsovits-error' : ''}`}>
              {t('settings.gptsovits.trainDuration', {
                seconds: Math.round(train.duration),
                min: train.minSeconds,
              })}
            </p>
          ) : null}
          <div className="ref-gptsovits-grid">
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.trainSeparate')}</span>
              <Switch
                checked={train.separate}
                onChange={train.setSeparate}
                size="small"
                disabled={train.running}
              />
            </label>
            <label className="ref-gptsovits-field">
              <span className="ref-settings-git-label">{t('settings.gptsovits.trainForce')}</span>
              <Switch
                checked={train.force}
                onChange={train.setForce}
                size="small"
                disabled={train.running}
              />
            </label>
          </div>
          <div className="ref-gptsovits-actions">
            <Button
              type="primary"
              size="small"
              loading={train.busy === 'train-start'}
              disabled={!train.name.trim() || train.files.length === 0 || train.running}
              onClick={() => void train.handleStart()}
            >
              {t('settings.gptsovits.trainStart')}
            </Button>
            <Button
              size="small"
              danger
              disabled={!train.running}
              onClick={() => void train.handleCancel()}
            >
              {t('settings.gptsovits.trainCancel')}
            </Button>
            <Button size="small" onClick={() => void train.refresh()}>
              {t('settings.gptsovits.trainRefresh')}
            </Button>
          </div>
          {train.log ? <pre className="ref-gptsovits-log">{train.log}</pre> : null}
        </>
      ) : null}
    </section>
  );
}
