import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/Feedback';
import type { LegacyImportSource } from '../types';
import { formatLegacyError } from '../utils';
import {
  ActionRow,
  Hint,
  PathInput,
  PathRow,
  Section,
  SectionTitle,
  SectionTitleRow,
  SourceList,
  SourcePath,
  SourceRow,
} from './styles';

/** 来源选择属性 */
export interface SourcePanelProps {
  /** 来源路径 */
  sourcePath: string;
  /** 更新来源路径 */
  onSourcePathChange: (value: string) => void;
  /** 已识别来源 */
  sources: LegacyImportSource[];
  /** 未识别路径 */
  rejected: Array<{ dataPath: string; errorCode: string }>;
  /** 当前来源 */
  activeSource: LegacyImportSource | null;
  /** 忙碌状态 */
  busy: 'detect' | 'add' | 'scan' | null;
  /** 识别默认来源 */
  onDetect: () => void;
  /** 添加路径并扫描 */
  onAdd: () => void;
  /** 重新扫描 */
  onRescan: () => void;
  /** 使用已识别来源 */
  onUseSource: (source: LegacyImportSource) => void;
}

/**
 * 旧版数据来源面板
 * @param props 面板属性
 * @returns 来源面板
 */
export const SourcePanel: React.FC<SourcePanelProps> = ({
  sourcePath,
  onSourcePathChange,
  sources,
  rejected,
  activeSource,
  busy,
  onDetect,
  onAdd,
  onRescan,
  onUseSource,
}: SourcePanelProps) => {
  const disabled = busy !== null;
  return (
    <Section>
      <SectionTitleRow>
        <SectionTitle>{t("Select legacy data directory")}</SectionTitle>
        <ActionRow>
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={busy === 'detect'}
            disabled={disabled}
            onClick={onDetect}
          >
            {t("Find default location")}
          </DownloaderButton>
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={busy === 'scan'}
            disabled={disabled || !activeSource}
            onClick={onRescan}
          >
            {t("Scan again")}
          </DownloaderButton>
        </ActionRow>
      </SectionTitleRow>
      <Hint>
        {t("The directory must contain user.json, system.json and download.session. Only these three files and referenced torrent files inside the directory are read; no other paths are accessed.")}
      </Hint>
      <PathRow>
        <PathInput
          value={sourcePath}
          placeholder={t("Example: C:\\\\Users\\\\you\\\\AppData\\\\Roaming\\\\Motrix")}
          disabled={disabled}
          onChange={(event) => onSourcePathChange(event.target.value)}
        />
        <DownloaderButton
          size="sm"
          variant="primary"
          loading={busy === 'add'}
          disabled={disabled || !sourcePath.trim()}
          onClick={onAdd}
        >
          {t("Detect and scan")}
        </DownloaderButton>
      </PathRow>
      {sources.length > 0 ? (
        <SourceList>
          {sources.map((source) => (
            <SourceRow
              key={source.sourceHandle}
              type="button"
              $active={activeSource?.sourceHandle === source.sourceHandle}
              disabled={disabled}
              onClick={() => onUseSource(source)}
            >
              <span>{source.name}</span>
              <SourcePath title={source.dataPath}>{source.dataPath}</SourcePath>
            </SourceRow>
          ))}
        </SourceList>
      ) : null}
      {rejected.map((item) => (
        <Alert key={item.dataPath} $tone="warning">
          {item.dataPath}: {formatLegacyError(item.errorCode)}
        </Alert>
      ))}
    </Section>
  );
};
