import { localized, t } from '../../../i18n';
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
const TAB_ITEMS = localized([
  { key: 'sources', label: "Source" },
  { key: 'candidates', label: "Candidate" },
  { key: 'history', label: "History" },
]);

/** 来源状态文案 */
const STATE_TEXT: Record<string, string> = localized({
  fresh: "Normal",
  cached: "Cache available",
  expired: "Expired",
  failed: "Failed",
  pending: "Pending fetch",
});

/** 候选原因文案 */
const REASON_TEXT: Record<string, string> = localized({
  selected: "Selected",
  capacity: "Capacity limit",
  blacklisted: "Blocklist",
  unsupported: "Protocol unsupported",
  cooldown: "Cooling down",
});

/** 同步结果文案 */
const OUTCOME_TEXT: Record<string, string> = localized({
  success: "Success",
  partial: "Partially successful",
  failed: "Failed",
});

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
    ? t("Loading")
    : list.pendingEngineApply
      ? t("Engine pending apply")
      : failed.length > 0
        ? t("{0} sources need attention", { "0": failed.length })
        : t("Last synced {0}", { "0": formatTrackerTime(list.lastSyncAt) });

  return (
    <Inline>
      <span title={summary}>{summary}</span>
      <DownloaderButton
        size="icon-sm"
        variant="ghost"
        aria-label={t("Sync details")}
        onClick={() => setOpen(true)}
      >
        <Info size={14} />
      </DownloaderButton>
      <Modal
        open={open}
        title={t("Tracker sync details")}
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
                  <span>{t("Last attempt")}</span>
                  <MutedText>{formatTrackerTime(list?.lastAttemptAt)}</MutedText>
                </DetailRow>
                <DetailRow>
                  <span>{t("Next check")}</span>
                  <MutedText>
                    {list?.settings.autoSync
                      ? formatTrackerTime(list?.nextCheckAt)
                      : t("Auto-sync is off")}
                  </MutedText>
                </DetailRow>
                <DetailRow>
                  <span>{t("Engine status")}</span>
                  <MutedText>
                    {list?.pendingEngineApply ? t("Pending apply") : t("Applied")}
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
                  const snapshot =
                    list?.snapshots[
                      `${kind === 'blacklist' ? 'blacklist' : 'tracker'}:${source.id}`
                    ];
                  return (
                    <DetailRow key={source.id}>
                      <StackTight>
                        <EllipsisText>{source.label}</EllipsisText>
                        <DetailDesc>
                          {snapshot?.urls.length ?? 0} {t("items ·")} {STATE_TEXT[state]}
                          {snapshot?.error ? ` · ${snapshot.error}` : ''}
                        </DetailDesc>
                      </StackTight>
                      <MutedText>{formatTrackerTime(snapshot?.lastSuccessAt)}</MutedText>
                    </DetailRow>
                  );
                })}
                {sources.length === 0 ? <DetailDesc>{t("No enabled sources")}</DetailDesc> : null}
              </DetailList>
            </>
          ) : null}
          {tab === 'candidates' ? (
            <>
              <DownloaderInput
                value={search}
                placeholder={t("Search candidates by URL")}
                onChange={(event) => setSearch(event.target.value)}
              />
              <DetailList>
                {candidates.slice(0, 100).map((candidate) => (
                  <DetailRow key={candidate.url}>
                    <WrapText>{candidate.url}</WrapText>
                    <MutedText>{REASON_TEXT[candidate.reason] ?? candidate.reason}</MutedText>
                  </DetailRow>
                ))}
                {candidates.length === 0 ? <DetailDesc>{t("No candidates")}</DetailDesc> : null}
              </DetailList>
            </>
          ) : null}
          {tab === 'history' ? (
            <DetailList>
              {(list?.history ?? []).map((run) => (
                <DetailRow key={run.id}>
                  <StackTight>
                    <span>
                      {OUTCOME_TEXT[run.outcome] ?? run.outcome} {t(" · Added")} {run.added} {t(" / Removed")}{' '}
                      {run.removed}
                    </span>
                    <DetailDesc>
                      {t("Success")} {run.successfulSources} {t(" · Failed")} {run.failedSources} {t(" · Selected")}{' '}
                      {run.selected}
                    </DetailDesc>
                  </StackTight>
                  <MutedText>{formatTrackerTime(run.finishedAt)}</MutedText>
                </DetailRow>
              ))}
              {(list?.history.length ?? 0) === 0 ? <DetailDesc>{t("No history")}</DetailDesc> : null}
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
              {t("Retry failed sources")}
            </DownloaderButton>
          ) : null}
        </Stack>
      </Modal>
    </Inline>
  );
};
