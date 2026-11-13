import React from 'react';
import { DownloaderSwitch } from '../../../components/ui/Form';
import {
  DownloaderEmpty,
  Spinner,
  StatusPill,
} from '../../../components/ui/Feedback';
import type {
  TrackerListResponse,
  TrackerSource,
} from '../../../../../../../main/utils/aria2/tracker/types';
import {
  EndText,
  HealthCell,
  HealthDot,
  HeaderDesc,
  HeaderRow,
  HeaderText,
  HeaderTitle,
  List,
  MutedText,
  Panel,
  PanelHeader,
  Row,
  UrlText,
} from './styles';
import { TrackerSourceEditor } from './SourceEditor';
import { buildEffectiveRows } from '../utils';

/** 有效 Tracker 面板属性 */
export interface EffectiveTrackerPanelProps {
  /** 列表数据 */
  list: TrackerListResponse | undefined;
  /** 搜索词 */
  filter: string;
  /** 是否同步中 */
  busy: boolean;
  /** 切换来源总开关 */
  onToggleEnabled: (enabled: boolean) => void;
  /** 保存来源 */
  onSaveSources: (sources: TrackerSource[]) => void;
}

/** 有效列表列宽 */
const COLUMNS = 'minmax(0, 1fr) 90px 150px 150px';

/**
 * 有效 Tracker 面板
 * @param props 面板属性
 * @returns 面板元素
 */
export const EffectiveTrackerPanel: React.FC<EffectiveTrackerPanelProps> = ({
  list,
  filter,
  busy,
  onToggleEnabled,
  onSaveSources,
}: EffectiveTrackerPanelProps) => {
  const rows = buildEffectiveRows(list, filter);
  const sources = list?.settings.sources ?? [];
  const enabled = list?.settings.sourcesEnabled ?? true;

  return (
    <Panel>
      <PanelHeader>
        <HeaderText>
          <HeaderTitle>
            启用有效 Tracker
            {busy ? <Spinner $size={12} aria-hidden="true" /> : null}
          </HeaderTitle>
          <HeaderDesc>
            自动同步来源并筛选健康 Tracker 写入引擎
          </HeaderDesc>
        </HeaderText>
        <DownloaderSwitch
          checked={enabled}
          disabled={busy}
          ariaLabel="启用有效 Tracker"
          onChange={onToggleEnabled}
        />
      </PanelHeader>

      <TrackerSourceEditor
        sources={sources}
        catalog={list?.builtinSources ?? []}
        disabled={busy}
        onChange={onSaveSources}
      />

      <List>
        <HeaderRow $columns={COLUMNS}>
          <span>Tracker URL</span>
          <EndText>延迟</EndText>
          <EndText>最近探测</EndText>
          <span>来源</span>
        </HeaderRow>
        {rows.length === 0 ? (
          <DownloaderEmpty
            title={busy ? '正在同步 Tracker' : '暂无有效 Tracker'}
            description={busy ? '完成后将自动刷新列表' : '请启用来源后执行同步'}
          />
        ) : (
          rows.map((row) => (
            <Row key={row.url} $columns={COLUMNS}>
              <UrlText title={row.url}>{row.url}</UrlText>
              <HealthCell>
                <EndText>
                  {row.responseTimeMs ? `${row.responseTimeMs} ms` : '—'}
                </EndText>
                <HealthDot $status={row.health} title={row.health} />
              </HealthCell>
              <EndText>{row.lastProbedAt ?? '—'}</EndText>
              <MutedText title={row.sourceLabels}>
                {row.sourceLabels || '—'}
              </MutedText>
            </Row>
          ))
        )}
      </List>

      {list?.pendingEngineApply ? (
        <StatusPill $tone="error" $compact>
          引擎待应用
        </StatusPill>
      ) : null}
    </Panel>
  );
};
