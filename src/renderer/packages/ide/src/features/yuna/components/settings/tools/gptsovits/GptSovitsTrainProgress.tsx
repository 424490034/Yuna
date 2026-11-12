// info GPT-SoVITS 训练分阶段进度卡

import { Button, Progress } from 'antd';
import type { GptSovitsTrainStatus } from '../../../../../../../../../../shared/ide/gptsovits';
import { useI18n } from '../../../../i18n';
import { TRAIN_STAGE_KEYS } from './useGptSovitsTraining';

/** 训练进度卡入参 */
export interface GptSovitsTrainProgressProps {
  /** 训练状态 */
  status: GptSovitsTrainStatus | null;
  /** 本地运行标记 */
  running: boolean;
  /** 开始训练按钮是否加载中 */
  forceBusy: boolean;
  /** 素材不足时强制训练 */
  onForceStart: () => void;
}

/**
 * GPT-SoVITS 训练分阶段进度卡
 */
export function GptSovitsTrainProgress(props: GptSovitsTrainProgressProps) {
  const { status, running, forceBusy, onForceStart } = props;
  const { t } = useI18n();
  /** 是否训练中 */
  const training = status?.running === true || running;
  /** 是否已完成 */
  const finished = !training && (status?.ok === true || status?.done === true);
  /** 是否失败 */
  const failed = !training && (status?.ok === false || Boolean(status?.error));
  /** 是否展示 */
  const visible = training || finished || failed;
  /** 进度百分比 */
  const percent = Math.max(0, Math.min(100, Math.round(status?.percent ?? 0)));
  /** 当前阶段 key */
  const stageKey = status?.stage ?? '';
  /** 当前阶段下标 */
  const stageIndex = TRAIN_STAGE_KEYS.findIndex((key) => key === stageKey);
  /** 已运行秒数 */
  const elapsedSeconds =
    training && typeof status?.started === 'number' && status.started > 0
      ? Math.max(0, Math.floor(Date.now() / 1000 - status.started))
      : 0;
  /** 格式化运行时长 */
  const elapsedText =
    elapsedSeconds >= 60
      ? `${Math.floor(elapsedSeconds / 60)}${t('settings.gptsovits.trainUnitMinute')} ${
          elapsedSeconds % 60
        }${t('settings.gptsovits.trainUnitSecond')}`
      : `${elapsedSeconds}${t('settings.gptsovits.trainUnitSecond')}`;
  /** 阶段状态 */
  const stepState = (index: number): 'done' | 'now' | 'todo' => {
    if (finished) return 'done';
    if (failed) return index <= stageIndex ? 'done' : 'todo';
    if (stageIndex < 0) return 'todo';
    if (index < stageIndex) return 'done';
    return index === stageIndex ? 'now' : 'todo';
  };
  /** 进度条颜色 */
  const progressColor = failed
    ? 'var(--void-status-error)'
    : finished
      ? 'var(--void-status-success)'
      : 'var(--void-accent)';

  if (!visible) return null;

  return (
    <div className="ref-gptsovits-train-progress">
      <div className="ref-gptsovits-train-progress-head">
        <span className="ref-gptsovits-train-progress-title">
          {training
            ? t('settings.gptsovits.trainRunning')
            : finished
              ? t('settings.gptsovits.trainDone')
              : t('settings.gptsovits.trainFailed')}
        </span>
        <span className="ref-gptsovits-train-progress-tags">
          {training ? (
            <span className="ref-gptsovits-muted">
              {t('settings.gptsovits.trainElapsed')} {elapsedText}
            </span>
          ) : null}
          <span className="ref-gptsovits-muted">{percent}%</span>
        </span>
      </div>
      <Progress
        percent={percent}
        showInfo={false}
        strokeColor={progressColor}
        railColor="var(--void-bg-2)"
        size="small"
      />
      <p className="ref-gptsovits-muted">
        {stageIndex >= 0
          ? t(`settings.gptsovits.trainStep.${TRAIN_STAGE_KEYS[stageIndex]}`)
          : status?.stage_label || ''}
        {status?.message ? ` · ${status.message}` : ''}
      </p>
      <div className="ref-gptsovits-train-steps">
        {TRAIN_STAGE_KEYS.map((key, index) => {
          const state = stepState(index);
          return (
            <span key={key} className={`ref-gptsovits-train-step is-${state}`}>
              {state === 'done' ? '✓ ' : state === 'now' ? '› ' : ''}
              {t(`settings.gptsovits.trainStep.${key}`)}
            </span>
          );
        })}
      </div>
      {typeof status?.audio_seconds === 'number' && status.audio_seconds > 0 ? (
        <span className="ref-gptsovits-muted">
          {t('settings.gptsovits.trainAudio')} {Math.round(status.audio_seconds)}s
        </span>
      ) : null}
      {status?.error ? <p className="ref-gptsovits-error">{status.error}</p> : null}
      {!training && status?.error && status.error.includes('有效语料') ? (
        <div className="ref-gptsovits-actions">
          <Button
            type="primary"
            size="small"
            loading={forceBusy}
            onClick={onForceStart}
          >
            {t('settings.gptsovits.trainForceStart')}
          </Button>
          <span className="ref-gptsovits-muted">
            {t('settings.gptsovits.trainForceHint')}
          </span>
        </div>
      ) : null}
    </div>
  );
}
