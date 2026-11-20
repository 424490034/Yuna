import { t } from '../../../i18n';
import React from 'react';
import type {
  TorrentExportResult,
  TorrentJobResult,
} from '../../../../../../../main/utils/torrent/types';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderSwitch } from '../../../components/ui/Form';
import { formatBytes } from '../utils';
import {
  Actions,
  CodeBlock,
  FieldHint,
  FieldLabel,
  ResultGrid,
  ResultItem,
  ResultLabel,
  ResultValue,
  SaveResult,
  Section,
  SwitchRow,
  SwitchText,
} from '../styles';

/** 结果面板属性 */
export interface ResultSummaryProps {
  /** 创建结果 */
  result: TorrentJobResult;
  /** 保存结果 */
  exported: TorrentExportResult | null;
  /** 是否保存中 */
  saving: boolean;
  /** 是否创建后做种 */
  seed: boolean;
  /** 设置做种开关 */
  onSeedChange: (value: boolean) => void;
  /** 保存种子 */
  onSave: () => void;
}

/**
 * 种子创建结果面板
 * @param props 结果属性
 * @returns 结果面板元素
 */
export const ResultSummary: React.FC<ResultSummaryProps> = ({
  result,
  exported,
  saving,
  seed,
  onSeedChange,
  onSave,
}: ResultSummaryProps) => {
  return (
    <Section aria-labelledby="create-torrent-result-title">
      <h2 id="create-torrent-result-title">{t("Created")}</h2>
      <ResultGrid>
        <ResultItem>
          <ResultLabel>{t("Name")}</ResultLabel>
          <ResultValue title={result.name}>{result.name}</ResultValue>
        </ResultItem>
        <ResultItem>
          <ResultLabel>{t("Total size")}</ResultLabel>
          <ResultValue>{formatBytes(result.totalSize)}</ResultValue>
        </ResultItem>
        <ResultItem>
          <ResultLabel>{t("File count")}</ResultLabel>
          <ResultValue>{result.fileCount}</ResultValue>
        </ResultItem>
        <ResultItem>
          <ResultLabel>{t("Pieces")}</ResultLabel>
          <ResultValue>
            {result.pieceCount} × {formatBytes(result.pieceLength)}
          </ResultValue>
        </ResultItem>
      </ResultGrid>
      <FieldLabel>{t("Info Hash")}</FieldLabel>
      <CodeBlock>{result.infoHash}</CodeBlock>
      {exported ? (
        <SaveResult>
          {t("Saved to")} {exported.path}
          {exported.seeding === 'submitted'
            ? t(", and the seeding task was submitted")
            : exported.seeding === 'failed'
              ? t(", but the seeding task failed to submit")
              : ''}
        </SaveResult>
      ) : (
        <>
          <SwitchRow>
            <SwitchText>
              <FieldLabel>{t("Seed immediately after creation")}</FieldLabel>
              <FieldHint>{t("Submit the task through the existing torrent flow")}</FieldHint>
            </SwitchText>
            <DownloaderSwitch
              checked={seed}
              ariaLabel={t("Seed immediately after creation")}
              onChange={onSeedChange}
            />
          </SwitchRow>
          <Actions>
            <DownloaderButton
              variant="primary"
              size="sm"
              loading={saving}
              onClick={onSave}
            >
              {t("Save torrent file")}
            </DownloaderButton>
          </Actions>
        </>
      )}
    </Section>
  );
};
