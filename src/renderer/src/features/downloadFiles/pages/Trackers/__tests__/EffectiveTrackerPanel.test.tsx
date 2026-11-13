import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  TrackerListResponse,
  TrackerSource,
} from '../../../../../../../main/utils/aria2/tracker/types';
import { BUILTIN_TRACKER_SOURCES } from '../../../../../../../main/utils/aria2/tracker/constants';
import { EffectiveTrackerPanel } from '../components/EffectiveTrackerPanel';

/** 构造来源 */
const source: TrackerSource = {
  ...BUILTIN_TRACKER_SOURCES[0],
  id: 'source-a',
  label: 'Source A',
  url: 'https://a.example/list.txt',
  builtin: true,
  enabled: true,
};

/** 构造列表响应 */
const list: TrackerListResponse = {
  effective: ['http://h1.example/announce'],
  blacklist: [],
  manualBlacklist: [],
  healthMap: {
    'http://h1.example/announce': {
      url: 'http://h1.example/announce',
      protocol: 'http',
      status: 'healthy',
      lastProbeMs: 120,
      lastProbeAt: 1_700_000_000_000,
      successCount: 1,
      failCount: 0,
      successRate: 1,
    },
  },
  sourceMap: { 'http://h1.example/announce': ['source-a'] },
  snapshots: {},
  candidates: [],
  history: [],
  firstSeen: {},
  lastSyncAt: null,
  lastProbeAt: null,
  lastAttemptAt: null,
  nextCheckAt: null,
  revision: 1,
  pendingEngineApply: false,
  settings: {
    autoSync: true,
    syncIntervalHours: 12,
    sourcesEnabled: true,
    sources: [source],
    blacklistEnabled: true,
    blacklistSources: [],
    probeEnabled: true,
    probeTimeoutMs: 5000,
    healthyThresholdMs: 3000,
    minSuccessRate: 0.5,
    maxTrackerCount: 50,
  },
  sync: {
    phase: 'idle',
    autoSync: true,
    intervalMs: 1,
    lastAttemptAt: 0,
    lastSyncAt: 0,
    trackerCount: 1,
    results: [],
    error: '',
  },
  builtinSources: [source],
};

describe('EffectiveTrackerPanel', () => {
  it('展示有效 Tracker 并支持来源开关', () => {
    const onToggleEnabled = jest.fn();
    const onSaveSources = jest.fn();

    render(
      <EffectiveTrackerPanel
        list={list}
        filter=""
        busy={false}
        onToggleEnabled={onToggleEnabled}
        onSaveSources={onSaveSources}
      />,
    );

    expect(screen.getByText('http://h1.example/announce')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: '启用有效 Tracker' }));
    expect(onToggleEnabled).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByLabelText('Source A'));
    expect(onSaveSources).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'source-a', enabled: false }),
    ]);
  });
});
