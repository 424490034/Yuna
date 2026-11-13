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
      <h2 id="create-torrent-result-title">创建完成</h2>
      <ResultGrid>
        <ResultItem>
          <ResultLabel>名称</ResultLabel>
          <ResultValue title={result.name}>{result.name}</ResultValue>
        </ResultItem>
        <ResultItem>
          <ResultLabel>总大小</ResultLabel>
          <ResultValue>{formatBytes(result.totalSize)}</ResultValue>
        </ResultItem>
        <ResultItem>
          <ResultLabel>文件数</ResultLabel>
          <ResultValue>{result.fileCount}</ResultValue>
        </ResultItem>
        <ResultItem>
          <ResultLabel>分片</ResultLabel>
          <ResultValue>
            {result.pieceCount} × {formatBytes(result.pieceLength)}
          </ResultValue>
        </ResultItem>
      </ResultGrid>
      <FieldLabel>Info Hash</FieldLabel>
      <CodeBlock>{result.infoHash}</CodeBlock>
      {exported ? (
        <SaveResult>
          已保存到 {exported.path}
          {exported.seeding === 'submitted'
            ? '，并已提交做种任务'
            : exported.seeding === 'failed'
              ? '，但做种任务提交失败'
              : ''}
        </SaveResult>
      ) : (
        <>
          <SwitchRow>
            <SwitchText>
              <FieldLabel>创建后立即做种</FieldLabel>
              <FieldHint>使用现有种子添加流程提交任务</FieldHint>
            </SwitchText>
            <DownloaderSwitch
              checked={seed}
              ariaLabel="创建后立即做种"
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
              保存种子文件
            </DownloaderButton>
          </Actions>
        </>
      )}
    </Section>
  );
};
