import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Activity, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { PanelShell } from '../../components/Shell/PanelShell';
import { Toolbar, ToolbarGroup, ToolbarSearch, ToolbarButton } from '../../components/Shell/Toolbar';
import { DownloaderButton } from '../../components/ui/Button';
import {
  DownloaderInput,
  DownloaderTextarea,
} from '../../components/ui/Form';
import { Alert, DownloaderEmpty, Spinner, StatusPill } from '../../components/ui/Feedback';
import { DownloaderTheme } from '../../styles/tokens';
import {
  useGetEffectiveTrackers,
  useGetTrackerSources,
  useProbeTrackers,
  useSaveTrackerBlacklist,
  useSaveTrackerSources,
  useSyncTrackers,
} from '../../../../apis/aria2/tracker';
import { useMessage } from '../../../../hooks/useMessage';
import type { TrackerProbeResult } from '../../../../../../main/utils/aria2/utils/trackerProbe';

/** 页内容器 */
const Content = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 12px;
  padding-bottom: 16px;
`;

/** 来源行 */
const SourceRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 100px 100px 90px 36px;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 6px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 来源地址 */
const SourceUrl = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 表头 */
const HeaderRow = styled(SourceRow)`
  min-height: 36px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
`;

/** 列表容器 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 添加行 */
const AddRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

/** Tracker 详情区 */
const DetailSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 区块标题 */
const SectionTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** Tracker 标签列表 */
const Chips = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 96px;
  overflow: auto;
`;

/** Tracker 标签 */
const Chip = styled.span<{ $tone?: 'ok' | 'bad' }>`
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid
    ${(props) => {
      if (props.$tone === 'ok') {
        return 'color-mix(in srgb, var(--dl-focus-ring) 55%, transparent)';
      }
      if (props.$tone === 'bad') {
        return 'color-mix(in srgb, var(--dl-destructive) 45%, transparent)';
      }
      return 'transparent';
    }};
  background: var(--dl-muted);
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  overflow-wrap: anywhere;
`;

/** 底部摘要 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 删除按钮 */
const RemoveButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-destructive);
  cursor: pointer;

  &:hover {
    background: color-mix(in srgb, var(--dl-destructive) 10%, transparent);
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/**
 * Tracker 管理页
 * @returns Tracker 页元素
 */
export const TrackersPage: React.FC = () => {
  const message = useMessage();
  const [sourcesResult, refetchSources] = useGetTrackerSources();
  const [effectiveResult, refetchEffective] = useGetEffectiveTrackers();
  const [, saveSources] = useSaveTrackerSources();
  const [, syncTrackers] = useSyncTrackers();
  const [, saveBlacklist] = useSaveTrackerBlacklist();
  const [probeResult, probeTrackers] = useProbeTrackers();
  const [search, setSearch] = useState('');
  const [newSource, setNewSource] = useState('');
  const [blacklistText, setBlacklistText] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingBlacklist, setSavingBlacklist] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [probing, setProbing] = useState(false);

  // 同步黑名单文本
  useEffect(() => {
    setBlacklistText((effectiveResult.data?.blacklist ?? []).join('\n'));
  }, [effectiveResult.data?.blacklist]);

  // 保存黑名单
  const handleSaveBlacklist = useCallback(async () => {
    const trackers = blacklistText
      .split(/\r?\n|,/g)
      .map((item) => item.trim())
      .filter(Boolean);
    setSavingBlacklist(true);
    try {
      await saveBlacklist({ data: { trackers } });
      await refetchEffective();
      message.success('Tracker 黑名单已保存');
    } catch (err) {
      message.error((err as Error).message || '保存黑名单失败');
    } finally {
      setSavingBlacklist(false);
    }
  }, [blacklistText, message, refetchEffective, saveBlacklist]);

  const sources = useMemo(
    () => sourcesResult.data?.sources ?? [],
    [sourcesResult.data?.sources],
  );
  const state = sourcesResult.data?.state;

  // 逐源状态映射
  const resultMap = useMemo(() => {
    const map = new Map(
      (state?.results ?? []).map((item) => [item.source, item]),
    );
    return map;
  }, [state?.results]);

  // 健康探测结果映射
  const probeMap = useMemo(() => {
    const map = new Map<string, TrackerProbeResult>();
    (probeResult.data?.results ?? []).forEach((item) => {
      map.set(item.url, item);
    });
    return map;
  }, [probeResult.data?.results]);

  // 可达 Tracker 数量
  const reachableCount = useMemo(
    () => [...probeMap.values()].filter((item) => item.reachable).length,
    [probeMap],
  );

  // 探测有效 Tracker
  const handleProbe = useCallback(async () => {
    const trackers = effectiveResult.data?.trackers ?? [];
    if (trackers.length === 0) {
      message.error('暂无有效 Tracker，请先同步');
      return;
    }
    setProbing(true);
    try {
      const result = await probeTrackers({
        data: { trackers: trackers.slice(0, 60) },
      });
      const reachable =
        result.data?.results.filter((item) => item.reachable).length ?? 0;
      message.success(
        `检测完成：${reachable} / ${result.data?.results.length ?? 0} 个可达`,
      );
    } catch (err) {
      message.error((err as Error).message || 'Tracker 检测失败');
    } finally {
      setProbing(false);
    }
  }, [effectiveResult.data?.trackers, message, probeTrackers]);

  // 过滤来源
  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return sources.filter((source) =>
      keyword ? source.toLowerCase().includes(keyword) : true,
    );
  }, [search, sources]);

  // 保存来源
  const handleSaveSources = useCallback(
    async (nextSources: string[]) => {
      setSaving(true);
      try {
        await saveSources({ data: { sources: nextSources } });
        await refetchSources();
        message.success('Tracker 源已更新');
        return true;
      } catch (err) {
        message.error((err as Error).message || '保存失败');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [message, refetchSources, saveSources],
  );

  // 添加来源
  const handleAdd = useCallback(async () => {
    const value = newSource.trim();
    if (!value || !/^https?:\/\//i.test(value)) {
      message.error('请输入有效的 HTTP(S) 地址');
      return;
    }
    if (sources.includes(value)) {
      message.error('该来源已存在');
      return;
    }
    const saved = await handleSaveSources([...sources, value]);
    if (saved) {
      setNewSource('');
    }
  }, [handleSaveSources, message, newSource, sources]);

  // 删除来源
  const handleRemove = useCallback(
    async (source: string) => {
      if (sources.length <= 1) {
        message.error('至少保留一个 Tracker 源');
        return;
      }
      await handleSaveSources(sources.filter((item) => item !== source));
    },
    [handleSaveSources, message, sources],
  );

  // 立即同步
  const handleSync = useCallback(async () => {
    setSyncing(true);
    try {
      await syncTrackers({ data: null });
      await refetchSources();
      message.success('Tracker 同步完成');
    } catch (err) {
      message.error((err as Error).message || '同步失败');
    } finally {
      setSyncing(false);
    }
  }, [message, refetchSources, syncTrackers]);

  return (
    <PanelShell
      title="Trackers"
      actions={
        <Toolbar>
          <ToolbarGroup>
            <ToolbarButton
              label={syncing ? '同步中' : '立即同步'}
              icon={syncing ? <Spinner $size={14} /> : <RefreshCw />}
              disabled={syncing || probing}
              onClick={handleSync}
            />
            <ToolbarButton
              label={probing ? '检测中' : '健康检测'}
              icon={probing ? <Spinner $size={14} /> : <Activity />}
              disabled={probing || syncing}
              onClick={handleProbe}
            />
          </ToolbarGroup>
          <ToolbarSearch
            value={search}
            onChange={setSearch}
            placeholder="按 URL 过滤…"
            icon={<Search />}
          />
        </Toolbar>
      }
      footer={
        <Footer>
          <span>
            {state?.phase === 'fetching' || state?.phase === 'applying'
              ? '正在更新 Tracker…'
              : `共 ${state?.trackerCount ?? 0} 个 Tracker`}
          </span>
          <span>
            最近成功：
            {state?.lastSyncAt
              ? new Date(state.lastSyncAt).toLocaleString()
              : '—'}
          </span>
        </Footer>
      }
    >
      <Content>
        {state?.phase === 'failed' && state.error ? (
          <Alert $tone="warning">{state.error}</Alert>
        ) : null}
        <AddRow>
          <DownloaderInput
            value={newSource}
            placeholder="https://example.com/trackers.txt"
            onChange={(event) => setNewSource(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                void handleAdd();
              }
            }}
          />
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={saving}
            onClick={handleAdd}
          >
            <Plus /> 添加
          </DownloaderButton>
        </AddRow>
        <List>
          <HeaderRow>
            <span>来源地址</span>
            <span>状态</span>
            <span>Tracker 数</span>
            <span>耗时</span>
            <span />
          </HeaderRow>
          {filtered.length === 0 ? (
            <DownloaderEmpty title="没有匹配的 Tracker 源" />
          ) : (
            filtered.map((source) => {
              const result = resultMap.get(source);
              const tone = result
                ? result.success
                  ? 'completed'
                  : 'error'
                : 'neutral';
              return (
                <SourceRow key={source}>
                  <SourceUrl title={source}>{source}</SourceUrl>
                  <StatusPill $tone={tone} $compact>
                    {result
                      ? result.success
                        ? '可用'
                        : '失败'
                      : '未检查'}
                  </StatusPill>
                  <span>{result?.trackerCount ?? '—'}</span>
                  <span>{result ? `${result.elapsedMs} ms` : '—'}</span>
                  <RemoveButton
                    type="button"
                    aria-label="移除来源"
                    onClick={() => handleRemove(source)}
                  >
                    <Trash2 />
                  </RemoveButton>
                </SourceRow>
              );
            })
          )}
        </List>
        <DetailSection>
          <SectionTitle>
            有效 Tracker（{effectiveResult.data?.trackers.length ?? 0}）
            {probeMap.size > 0
              ? ` · 可达 ${reachableCount} / ${probeMap.size}`
              : ''}
          </SectionTitle>
          <Chips>
            {(effectiveResult.data?.trackers ?? []).slice(0, 120).map((tracker) => {
              const probe = probeMap.get(tracker);
              return (
                <Chip
                  key={tracker}
                  $tone={
                    probe ? (probe.reachable ? 'ok' : 'bad') : undefined
                  }
                  title={
                    probe
                      ? `${probe.reachable ? '可达' : '不可达'} · ${
                          probe.latencyMs
                        } ms${probe.error ? ` · ${probe.error}` : ''}`
                      : '点击“健康检测”查看可达性'
                  }
                >
                  {tracker}
                  {probe ? ` · ${probe.latencyMs}ms` : ''}
                </Chip>
              );
            })}
            {(effectiveResult.data?.trackers.length ?? 0) === 0 ? (
              <span>暂无生效 Tracker，请先同步</span>
            ) : null}
          </Chips>
          <SectionTitle>黑名单 Tracker</SectionTitle>
          <DownloaderTextarea
            rows={4}
            value={blacklistText}
            placeholder="每行一个 Tracker URL，保存后立即生效"
            onChange={(event) => setBlacklistText(event.target.value)}
          />
          <div>
            <DownloaderButton
              size="sm"
              variant="outline"
              loading={savingBlacklist}
              onClick={handleSaveBlacklist}
            >
              保存黑名单
            </DownloaderButton>
          </div>
        </DetailSection>
      </Content>
    </PanelShell>
  );
};
