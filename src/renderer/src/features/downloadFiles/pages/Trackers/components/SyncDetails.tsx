import React, { useMemo } from 'react';
import { Info, RefreshCw } from 'lucide-react';
import { Modal } from 'antd';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderInput } from '../../../components/ui/Form';
import { DownloaderTabs } from '../../../components/ui/Tabs';
import type {
  TrackerListResponse,
  TrackerSource,
} from '../../../../../../../main/utils/aria2/tracker/types';
import {
  DetailDesc,
  DetailList,
  DetailRow,
  EllipsisText,
  Inline,
  MutedText,
  Section,
  Stack,
  StackTight,
  WrapText,
} from './styles';
import { formatTrackerTime, resolveSourceState } from '../utils';

/** 同步详情属性 */
export interface TrackerSyncDetailsProps {
  /** 列表数据 */
  list: TrackerListResponse | undefined;
  /** 当前 Tab */
  kind: 'effective' | 'blacklist';
  /** 是否忙碌 */
  busy: boolean;
  /** 重试失败来源 */
  onRetry: () => void;
}

/** Tab 选项 */
const TAB_ITEMS = [
  { key: 'sources', label: '来源' },
  { key: 'candidates', label: '候选' },
  { key: 'history', label: '历史' },
];

/** 来源状态文案 */
const STATE_TEXT: Record<string, string> = {
  fresh: '正常',
  cached: '缓存可用',
  expired: '已过期',
  failed: '失败',
  pending: '待抓取',
};

/** 候选原因文案 */
const REASON_TEXT: Record<string, string> = {
  selected: '已选中',
  capacity: '容量限制',
  blacklisted: '黑名单',
  unsupported: '协议不支持',
  cooldown: '冷却中',
};

/** 同步结果文案 */
const OUTCOME_TEXT: Record<string, string> = {
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};

/**
 * Tracker 同步详情
 * @param props 详情属性
 * @returns 详情元素
 */
export const TrackerSyncDetails: React.FC<TrackerSyncDetailsProps> = ({
  list,
  kind,
  busy,
  onRetry,
}: TrackerSyncDetailsProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState('sources');
  const [search, setSearch] = React.useState('');

  const sources: TrackerSource[] = useMemo(() => {
    if (!list) {
      return [];
    }
    const catalog =
      kind === 'blacklist' ? list.settings.blacklistSources : list.settings.sources;
    return catalog.filter((source) => source.enabled);
  }, [kind, list]);

  const failed = sources.filter((source) => {
    if (!list) {
      return false;
    }
    const state = resolveSourceState(list, kind === 'blacklist' ? 'blacklist' : 'tracker', source);
    return state === 'failed' || state === 'expired';
  });

  const candidates = (list?.candidates ?? []).filter((candidate) =>
    candidate.url.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const summary = !list
    ? '加载中'
    : list.pendingEngineApply
      ? '引擎待应用'
      : failed.length > 0
        ? `${failed.length} 个来源需处理`
        : `最近同步 ${formatTrackerTime(list.lastSyncAt)}`;

  return (
    <Inline>
      <span title={summary}>{summary}</span>
      <DownloaderButton
        size="icon-sm"
        variant="ghost"
        aria-label="同步详情"
        onClick={() => setOpen(true)}
      >
        <Info size={14} />
      </DownloaderButton>
      <Modal
        open={open}
        title="Tracker 同步详情"
        footer={null}
        width={720}
        className="dl-confirm-modal"
        getContainer={() =>
          containerId ? (document.getElementById(containerId) as HTMLElement) : document.body
        }
        onCancel={() => setOpen(false)}
      >
        <Stack>
          <DownloaderTabs items={TAB_ITEMS} value={tab} onChange={setTab} />
          {tab === 'sources' ? (
            <>
              <Section>
                <DetailRow>
                  <span>最近尝试</span>
                  <MutedText>{formatTrackerTime(list?.lastAttemptAt)}</MutedText>
                </DetailRow>
                <DetailRow>
                  <span>下次检查</span>
                  <MutedText>
                    {list?.settings.autoSync
                      ? formatTrackerTime(list?.nextCheckAt)
                      : '自动同步已关闭'}
                  </MutedText>
                </DetailRow>
                <DetailRow>
                  <span>引擎状态</span>
                  <MutedText>
                    {list?.pendingEngineApply ? '待应用' : '已应用'}
                  </MutedText>
                </DetailRow>
              </Section>
              <DetailList>
                {sources.map((source) => {
                  const state = list
                    ? resolveSourceState(
                        list,
                        kind === 'blacklist' ? 'blacklist' : 'tracker',
                        source,
                      )
                    : 'pending';
                  const snapshot = list?.snapshots[
                    `${kind === 'blacklist' ? 'blacklist' : 'tracker'}:${source.id}`
                  ];
                  return (
                    <DetailRow key={source.id}>
                      <StackTight>
                        <EllipsisText>{source.label}</EllipsisText>
                        <DetailDesc>
                          {snapshot?.urls.length ?? 0} 条 · {STATE_TEXT[state]}
                          {snapshot?.error ? ` · ${snapshot.error}` : ''}
                        </DetailDesc>
                      </StackTight>
                      <MutedText>{formatTrackerTime(snapshot?.lastSuccessAt)}</MutedText>
                    </DetailRow>
                  );
                })}
                {sources.length === 0 ? <DetailDesc>暂无启用的来源</DetailDesc> : null}
              </DetailList>
            </>
          ) : null}
          {tab === 'candidates' ? (
            <>
              <DownloaderInput
                value={search}
                placeholder="按 URL 搜索候选"
                onChange={(event) => setSearch(event.target.value)}
              />
              <DetailList>
                {candidates.slice(0, 100).map((candidate) => (
                  <DetailRow key={candidate.url}>
                    <WrapText>{candidate.url}</WrapText>
                    <MutedText>{REASON_TEXT[candidate.reason] ?? candidate.reason}</MutedText>
                  </DetailRow>
                ))}
                {candidates.length === 0 ? <DetailDesc>暂无候选</DetailDesc> : null}
              </DetailList>
            </>
          ) : null}
          {tab === 'history' ? (
            <DetailList>
              {(list?.history ?? []).map((run) => (
                <DetailRow key={run.id}>
                  <StackTight>
                    <span>
                      {OUTCOME_TEXT[run.outcome] ?? run.outcome} · 新增 {run.added} / 移除{' '}
                      {run.removed}
                    </span>
                    <DetailDesc>
                      成功 {run.successfulSources} · 失败 {run.failedSources} · 选中{' '}
                      {run.selected}
                    </DetailDesc>
                  </StackTight>
                  <MutedText>{formatTrackerTime(run.finishedAt)}</MutedText>
                </DetailRow>
              ))}
              {(list?.history.length ?? 0) === 0 ? <DetailDesc>暂无历史</DetailDesc> : null}
            </DetailList>
          ) : null}
          {failed.length > 0 ? (
            <DownloaderButton
              size="sm"
              variant="outline"
              loading={busy}
              onClick={onRetry}
            >
              <RefreshCw size={14} />
              重试失败来源
            </DownloaderButton>
          ) : null}
        </Stack>
      </Modal>
    </Inline>
  );
};
