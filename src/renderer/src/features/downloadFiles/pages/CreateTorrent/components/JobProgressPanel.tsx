import { t } from '../../../i18n';
import React from 'react';
import type { TorrentProgress } from '../../../../../../../main/utils/torrent/types';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderProgress } from '../../../components/ui/Feedback';
import { formatBytes, percentOf } from '../utils';
import {
  Actions,
  CurrentFile,
  ProgressMeta,
  Section,
} from '../styles';

/** 进度面板属性 */
export interface JobProgressPanelProps {
  /** 当前进度 */
  progress: TorrentProgress;
  /** 是否取消中 */
  cancelling: boolean;
  /** 取消回调 */
  onCancel: () => void;
}

/**
 * 种子创建进度面板
 * @param props 进度属性
 * @returns 进度面板元素
 */
export const JobProgressPanel: React.FC<JobProgressPanelProps> = ({
  progress,
  cancelling,
  onCancel,
}: JobProgressPanelProps) => {
  const percent = percentOf(progress.processed, progress.total);
  return (
    <Section role="status" aria-live="polite">
      <ProgressMeta>
        <span>{t("Calculating piece hashes")}</span>
        <span>{percent.toFixed(0)}%</span>
      </ProgressMeta>
      <DownloaderProgress percent={percent} ariaLabel={t("Torrent creation progress")} />
      <ProgressMeta>
        <CurrentFile title={progress.currentFile}>
          {progress.currentFile || t("Preparing")}
        </CurrentFile>
        <span>
          {formatBytes(progress.processed)} / {formatBytes(progress.total)}
        </span>
      </ProgressMeta>
      <Actions>
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={cancelling}
          onClick={onCancel}
        >
          {t("Cancel creation")}
        </DownloaderButton>
      </Actions>
    </Section>
  );
};
