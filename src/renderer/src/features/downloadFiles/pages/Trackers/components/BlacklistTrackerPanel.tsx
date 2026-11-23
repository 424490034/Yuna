import { t } from '../../../i18n';
import React, { useCallback, useEffect, useState } from 'react';
import {
  DownloaderSwitch,
  DownloaderTextarea,
} from '../../../components/ui/Form';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderEmpty, Spinner } from '../../../components/ui/Feedback';
import type {
  TrackerListResponse,
  TrackerSource,
} from '../../../../../../../main/utils/aria2/tracker/types';
import {
  HeaderDesc,
  HeaderRow,
  HeaderText,
  HeaderTitle,
  List,
  MutedText,
  Panel,
  PanelHeader,
  Row,
  Section,
  SectionTitle,
  UrlText,
} from './styles';
import { TrackerSourceEditor } from './SourceEditor';
import { buildBlacklistRows } from '../utils';

/** 黑名单面板属性 */
export interface BlacklistTrackerPanelProps {
  /** 列表数据 */
  list: TrackerListResponse | undefined;
  /** 搜索词 */
  filter: string;
  /** 是否同步中 */
  busy: boolean;
  /** 保存中 */
  saving: boolean;
  /** 切换来源总开关 */
  onToggleEnabled: (enabled: boolean) => void;
  /** 保存来源 */
  onSaveSources: (sources: TrackerSource[]) => void | Promise<void>;
  /** 保存手动黑名单 */
  onSaveBlacklist: (trackers: string[]) => void;
}

/** 黑名单列宽 */
const COLUMNS = 'minmax(0, 1fr) 220px';

/**
 * 黑名单面板
 * @param props 面板属性
 * @returns 面板元素
 */
export const BlacklistTrackerPanel: React.FC<BlacklistTrackerPanelProps> = ({
  list,
  filter,
  busy,
  saving,
  onToggleEnabled,
  onSaveSources,
  onSaveBlacklist,
}: BlacklistTrackerPanelProps) => {
  const [manual, setManual] = useState('');
  const rows = buildBlacklistRows(list, filter);
  const sources = list?.settings.blacklistSources ?? [];
  const enabled = list?.settings.blacklistEnabled ?? true;

  // 同步手动黑名单文本
  useEffect(() => {
    setManual((list?.manualBlacklist ?? []).join('\n'));
  }, [list?.manualBlacklist]);

  // 保存手动黑名单
  const handleSave = useCallback(() => {
    const trackers = manual
      .split(/\r?\n|,/g)
      .map((item) => item.trim())
      .filter(Boolean);
    onSaveBlacklist(trackers);
  }, [manual, onSaveBlacklist]);

  return (
    <Panel>
      <PanelHeader>
        <HeaderText>
          <HeaderTitle>
            {t('Enable blocklist')}
            {busy ? <Spinner $size={12} aria-hidden="true" /> : null}
          </HeaderTitle>
          <HeaderDesc>
            {t('Exclude unwanted trackers from sources and the manual list')}
          </HeaderDesc>
        </HeaderText>
        <DownloaderSwitch
          checked={enabled}
          disabled={busy}
          ariaLabel={t('Enable blocklist')}
          onChange={onToggleEnabled}
        />
      </PanelHeader>

      <TrackerSourceEditor
        sources={sources}
        catalog={sources.filter((source) => source.builtin)}
        disabled={busy}
        onChange={onSaveSources}
      />

      <List>
        <HeaderRow $columns={COLUMNS}>
          <span>{t('Tracker URL')}</span>
          <span>{t('Source')}</span>
        </HeaderRow>
        {rows.length === 0 ? (
          <DownloaderEmpty
            title={t('No blocklisted trackers')}
            description={t('Fetched or manually added sources appear here')}
          />
        ) : (
          rows.map((row) => (
            <Row key={row.url} $columns={COLUMNS}>
              <UrlText title={row.url}>{row.url}</UrlText>
              <MutedText title={row.sourceLabels}>
                {row.sourceLabels || '—'}
              </MutedText>
            </Row>
          ))
        )}
      </List>

      <Section>
        <SectionTitle>{t('Manual blocklist')}</SectionTitle>
        <DownloaderTextarea
          rows={4}
          value={manual}
          placeholder={t('One tracker URL per line; commas are supported')}
          onChange={(event) => setManual(event.target.value)}
        />
        <DownloaderButton
          size="sm"
          variant="outline"
          loading={saving}
          onClick={handleSave}
        >
          {t('Save blocklist')}
        </DownloaderButton>
      </Section>
    </Panel>
  );
};
