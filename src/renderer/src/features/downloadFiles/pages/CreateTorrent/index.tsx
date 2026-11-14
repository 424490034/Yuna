import { t } from '../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import type { TorrentOptions } from '../../../../../../main/utils/torrent/types';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderButton } from '../../components/ui/Button';
import { JobProgressPanel } from './components/JobProgressPanel';
import { MetadataForm } from './components/MetadataForm';
import { ResultSummary } from './components/ResultSummary';
import { SourcePicker } from './components/SourcePicker';
import { useCreateTorrentWorkflow } from './hooks/useCreateTorrentWorkflow';
import { ErrorText, ScrollBody } from './styles';
import { splitLines } from './utils';
import type { TorrentMetadataValues } from './components/MetadataForm';

/** 默认元数据 */
const DEFAULT_METADATA: TorrentMetadataValues = {
  trackers: '',
  webSeeds: '',
  comment: '',
  sourceTag: '',
  isPrivate: false,
  pieceLength: 'auto',
};

/**
 * 创建种子页面
 * @returns 创建种子页面元素
 */
export const CreateTorrentPage: React.FC = () => {
  const workflow = useCreateTorrentWorkflow();
  const [metadata, setMetadata] = useState<TorrentMetadataValues>(DEFAULT_METADATA);

  // 更新元数据字段
  const handleMetadataChange = useCallback(
    (patch: Partial<TorrentMetadataValues>) => {
      setMetadata((previous) => ({ ...previous, ...patch }));
    },
    [],
  );

  // 私有种子缺少 Tracker 时禁止创建
  const privateWithoutTracker = useMemo(
    () => metadata.isPrivate && splitLines(metadata.trackers).length === 0,
    [metadata.isPrivate, metadata.trackers],
  );

  // 表单是否锁定
  const locked =
    workflow.status === 'hashing' ||
    workflow.status === 'ready' ||
    workflow.saving ||
    workflow.sourceLoading;

  // 是否允许创建
  const canCreate =
    Boolean(workflow.source) &&
    !locked &&
    !privateWithoutTracker &&
    workflow.status !== 'ready';

  // 提交创建作业
  const handleCreate = useCallback(() => {
    const options: Partial<TorrentOptions> = {
      trackers: splitLines(metadata.trackers),
      webSeeds: splitLines(metadata.webSeeds),
      comment: metadata.comment.trim() || undefined,
      source: metadata.sourceTag.trim() || undefined,
      private: metadata.isPrivate,
      pieceLength:
        metadata.pieceLength === 'auto'
          ? undefined
          : Number(metadata.pieceLength),
    };
    void workflow.create(options);
  }, [metadata, workflow]);

  // 选择来源
  const handlePick = useCallback(
    (kind: 'file' | 'directory') => {
      void workflow.pickSource(kind);
    },
    [workflow],
  );

  // 取消创建
  const handleCancel = useCallback(() => {
    void workflow.cancel();
  }, [workflow]);

  // 保存种子
  const handleSave = useCallback(() => {
    void workflow.save(workflow.seed);
  }, [workflow]);

  return (
    <PanelShell
      title={t("Create torrent")}
      contentPadding="0 24px"
      actions={
        <DownloaderButton
          variant="ghost"
          size="sm"
          disabled={workflow.status === 'hashing' || workflow.saving}
          onClick={workflow.reset}
        >
          {t("Reset")}
        </DownloaderButton>
      }
      footer={
        workflow.status !== 'ready' && workflow.status !== 'hashing' ? (
          <div>
            <DownloaderButton
              variant="primary"
              size="sm"
              disabled={!canCreate || privateWithoutTracker}
              onClick={handleCreate}
            >
              {t("Create torrent")}
            </DownloaderButton>
          </div>
        ) : undefined
      }
    >
      <ScrollBody>
        <SourcePicker
          source={workflow.source}
          loading={workflow.sourceLoading}
          disabled={locked}
          onPick={handlePick}
        />
        <MetadataForm
          values={metadata}
          disabled={locked}
          onChange={handleMetadataChange}
        />
        {workflow.status === 'hashing' ? (
          <JobProgressPanel
            progress={workflow.progress}
            cancelling={workflow.cancelling}
            onCancel={handleCancel}
          />
        ) : null}
        {workflow.result && workflow.status === 'ready' ? (
          <ResultSummary
            result={workflow.result}
            exported={workflow.exported}
            saving={workflow.saving}
            seed={workflow.seed}
            onSeedChange={workflow.setSeed}
            onSave={handleSave}
          />
        ) : null}
        {workflow.status === 'cancelled' ? (
          <ErrorText role="status">{t("Creation cancelled; adjust the options and try again.")}</ErrorText>
        ) : null}
        {workflow.error ? (
          <ErrorText role="alert">{workflow.error}</ErrorText>
        ) : null}
        {privateWithoutTracker ? (
          <ErrorText role="alert">{t("A private torrent requires at least one tracker.")}</ErrorText>
        ) : null}
      </ScrollBody>
    </PanelShell>
  );
};

export default CreateTorrentPage;
