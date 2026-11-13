import React, { useCallback, useState } from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import { PanelShell } from '../../components/Shell/PanelShell';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSearch,
} from '../../components/Shell/Toolbar';
import { Alert, Spinner } from '../../components/ui/Feedback';
import { DownloaderTabs } from '../../components/ui/Tabs';
import type { TrackerSource } from '../../../../../../main/utils/aria2/tracker/types';
import { EffectiveTrackerPanel } from './components/EffectiveTrackerPanel';
import { BlacklistTrackerPanel } from './components/BlacklistTrackerPanel';
import { TrackerSyncDetails } from './components/SyncDetails';
import { Footer, Panel } from './components/styles';
import { useTrackerData } from './hooks/useTrackerData';

/** Tab 选项 */
const TAB_ITEMS = [
  { key: 'effective', label: '有效 Tracker' },
  { key: 'blacklist', label: '黑名单' },
];

/**
 * Tracker 管理页
 * @returns Tracker 页面元素
 */
export const TrackersPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'effective' | 'blacklist'>('effective');
  const data = useTrackerData();
  const busy = data.busy !== null;
  const list = data.list;

  // 切换有效 Tracker 开关
  const handleToggleEffective = useCallback(
    (enabled: boolean) => {
      void data.saveSettings({ sourcesEnabled: enabled }, enabled);
    },
    [data],
  );

  // 切换黑名单开关
  const handleToggleBlacklist = useCallback(
    (enabled: boolean) => {
      void data.saveSettings({ blacklistEnabled: enabled }, enabled);
    },
    [data],
  );

  // 保存有效来源
  const handleSaveEffectiveSources = useCallback(
    (sources: TrackerSource[]) => {
      void data.saveSources('tracker', sources);
    },
    [data],
  );

  // 保存黑名单来源
  const handleSaveBlacklistSources = useCallback(
    (sources: TrackerSource[]) => {
      void data.saveSources('blacklist', sources);
    },
    [data],
  );

  // 保存手动黑名单
  const handleSaveBlacklist = useCallback(
    (trackers: string[]) => {
      void data.saveBlacklist(trackers);
    },
    [data],
  );

  return (
    <PanelShell
      title="Trackers"
      actions={
        <Toolbar>
          <ToolbarGroup>
            <ToolbarButton
              label={data.busy === 'sync' ? '同步中' : '立即同步'}
              icon={data.busy === 'sync' ? <Spinner $size={16} /> : <RefreshCw />}
              disabled={busy}
              onClick={() => void data.sync()}
            />
            <ToolbarButton
              label={data.busy === 'refresh' ? '刷新中' : '刷新健康'}
              icon={data.busy === 'refresh' ? <Spinner $size={16} /> : <Activity />}
              disabled={busy}
              onClick={() => void data.refresh()}
            />
          </ToolbarGroup>
          <ToolbarSearch
            value={search}
            onChange={setSearch}
            placeholder="按 URL 或来源过滤"
            icon={<Search />}
          />
        </Toolbar>
      }
      footer={
        <Footer>
          <TrackerSyncDetails
            list={list}
            kind={tab}
            busy={busy}
            onRetry={() => void data.retry()}
          />
          <span>
            {tab === 'effective'
              ? `有效 ${list?.effective.length ?? 0} 条`
              : `黑名单 ${list?.blacklist.length ?? 0} 条`}
            {list ? ` · 版本 ${list.revision}` : ''}
          </span>
        </Footer>
      }
    >
      <Panel>
        {data.error ? <Alert $tone="error">{data.error}</Alert> : null}
        <DownloaderTabs
          items={TAB_ITEMS}
          value={tab}
          block
          onChange={(key) => setTab(key as 'effective' | 'blacklist')}
        />
        {tab === 'effective' ? (
          <EffectiveTrackerPanel
            list={list}
            filter={search}
            busy={busy}
            onToggleEnabled={handleToggleEffective}
            onSaveSources={handleSaveEffectiveSources}
          />
        ) : (
          <BlacklistTrackerPanel
            list={list}
            filter={search}
            busy={busy}
            saving={data.busy === 'blacklist'}
            onToggleEnabled={handleToggleBlacklist}
            onSaveSources={handleSaveBlacklistSources}
            onSaveBlacklist={handleSaveBlacklist}
          />
        )}
      </Panel>
    </PanelShell>
  );
};

export default TrackersPage;
