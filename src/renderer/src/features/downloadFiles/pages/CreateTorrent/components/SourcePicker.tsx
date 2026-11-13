import { t } from '../../../i18n';
import React from 'react';
import { File, Folder } from 'lucide-react';
import type { PickTorrentSourceResponse } from '../../../../../../../main/utils/nodeServer/server/aria2/torrent';
import type { TorrentSourceKind } from '../../../../../../../main/utils/torrent/types';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Actions,
  Section,
  SectionTitle,
  SourceCard,
  SourceIcon,
  SourceInfo,
  SourceName,
  SourcePath,
} from '../styles';

/** 来源选择属性 */
export interface SourcePickerProps {
  /** 已选来源 */
  source: PickTorrentSourceResponse | null;
  /** 是否选择中 */
  loading: boolean;
  /** 是否禁用 */
  disabled: boolean;
  /** 选择来源 */
  onPick: (kind: TorrentSourceKind) => void;
}

/**
 * 种子来源选择区
 * @param props 选择属性
 * @returns 来源选择元素
 */
export const SourcePicker: React.FC<SourcePickerProps> = ({
  source,
  loading,
  disabled,
  onPick,
}: SourcePickerProps) => {
  const Icon = source?.kind === 'directory' ? Folder : File;
  return (
    <Section aria-labelledby="create-torrent-source-title">
      <SectionTitle id="create-torrent-source-title">{t("Source")}</SectionTitle>
      {source ? (
        <SourceCard>
          <SourceIcon aria-hidden="true">
            <Icon size={18} />
          </SourceIcon>
          <SourceInfo>
            <SourceName title={source.name}>{source.name}</SourceName>
            <SourcePath title={source.path}>{source.path}</SourcePath>
          </SourceInfo>
        </SourceCard>
      ) : null}
      <Actions>
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={loading}
          disabled={disabled}
          onClick={() => onPick('file')}
        >
          <File size={14} />
          {t("Select file")}
        </DownloaderButton>
        <DownloaderButton
          variant="outline"
          size="sm"
          loading={loading}
          disabled={disabled}
          onClick={() => onPick('directory')}
        >
          <Folder size={14} />
          {t("Select directory")}
        </DownloaderButton>
      </Actions>
    </Section>
  );
};
