/**
 * 七期 Spotlight 查询卡：在本地工作区执行文件名/路径排序查询，不联网、不调用模型。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Phase7CapabilitySettings } from '../../../../../../../../../shared/ide/capabilityPhase7Settings';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** Spotlight 策略状态载荷 */
interface SpotlightStatus {
  /** 是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 候选上限 */
  maxCandidates: number;
  /** 返回条数上限 */
  maxTopN: number;
}
/** Spotlight 候选摘要 */
interface SpotlightCandidateSummary {
  /** 稳定标识 */
  id?: string;
  /** 相对或绝对路径 */
  path: string;
  /** 展示名称 */
  name?: string;
}
/** Spotlight 评分摘要 */
interface SpotlightScoreSummary {
  /** 命中类型 */
  matchKind: string;
  /** 总分 */
  total: number;
}
/** Spotlight 源码片段摘要 */
interface SpotlightPassageSummary {
  /** 起始行（1 基，含） */
  startLine: number;
  /** 结束行（1 基，含） */
  endLine: number;
  /** 片段文本 */
  text: string;
  /** 命中行号 */
  hitLines: number[];
  /** 是否发生裁剪 */
  clipped: boolean;
}
/** Spotlight 排序条目 */
interface SpotlightRankedItemSummary {
  /** 原始候选 */
  candidate: SpotlightCandidateSummary;
  /** 评分明细 */
  score: SpotlightScoreSummary;
  /** 源码片段 */
  passage?: SpotlightPassageSummary;
}
/** Spotlight 查询意图摘要 */
interface SpotlightIntentSummary {
  /** 意图标签 */
  label: string;
  /** 归一化查询词 */
  tokens: string[];
  /** 是否多词 */
  multiWord: boolean;
}
/** Spotlight 查询结果载荷 */
interface SpotlightQueryResult {
  /** 是否启用 */
  enabled: boolean;
  /** 是否仅本地执行 */
  localOnly: boolean;
  /** 结果原因 */
  reason: string;
  /** 查询意图 */
  intent?: SpotlightIntentSummary;
  /** 是否发生截断 */
  truncated: boolean;
  /** 工作区扫描条目数 */
  scanned: number;
  /** 参与排序的候选数 */
  considered: number;
  /** 截断前命中数 */
  matched: number;
  /** top-N 排序条目 */
  items: SpotlightRankedItemSummary[];
}
/** Spotlight 运行时数据联合类型 */
type SpotlightRuntimeData = SpotlightStatus | SpotlightQueryResult;
/** 卡片属性 */
interface SettingsPhase7SpotlightCardProps {
  /** 七期能力设置 */
  settings: Phase7CapabilitySettings;
}
/** 判断是否为策略状态载荷 */
function isSpotlightStatus(data: SpotlightRuntimeData): data is SpotlightStatus {
  return 'maxCandidates' in data && 'maxTopN' in data && !('items' in data);
}
/** 判断是否为查询结果载荷 */
function isSpotlightQueryResult(data: SpotlightRuntimeData): data is SpotlightQueryResult {
  return 'items' in data && 'scanned' in data;
}
/** 生成排序条目的稳定键 */
function buildItemKey(item: SpotlightRankedItemSummary): string {
  return item.candidate.id ?? item.candidate.path;
}
/** 意图标签展示文案 */
const SPOTLIGHT_INTENT_LABELS: Record<string, string> = {
  empty: '空查询',
  path: '路径',
  filename: '文件名',
  symbol: '符号',
  content: '内容',
};
/** 读取意图标签展示文案 */
function spotlightIntentLabel(label: string): string {
  return SPOTLIGHT_INTENT_LABELS[label] ?? label;
}

/** 七期 Spotlight 查询卡 */
export function SettingsPhase7SpotlightCard({ settings }: SettingsPhase7SpotlightCardProps) {
  /** 工作区根目录输入 */
  const [root, setRoot] = useState('');
  /** 查询词输入 */
  const [query, setQuery] = useState('');
  /** 最近一次查询结果 */
  const [queryResult, setQueryResult] = useState<SpotlightQueryResult | null>(null);
  /** 最近一次策略状态快照（查询会覆盖 Hook 数据，需单独留存） */
  const [statusSnapshot, setStatusSnapshot] = useState<SpotlightStatus | null>(null);
  /** 七期 Spotlight 运行时状态 */
  const { data, error, loading, run } = usePhase7Runtime<SpotlightRuntimeData>({
    domain: 'spotlight',
    action: 'status',
    auto: true,
  });

  /** 记录策略状态快照，避免查询结果覆盖后丢失策略展示 */
  useEffect(() => {
    if (data && isSpotlightStatus(data)) {
      setStatusSnapshot(data);
    }
  }, [data]);

  /** 策略状态展示数据 */
  const statusView = useMemo(() => {
    if (data && isSpotlightStatus(data)) {
      return data;
    }
    return statusSnapshot;
  }, [data, statusSnapshot]);

  /** Spotlight 是否已在设置中启用 */
  const enabled = settings.spotlight.enabled;
  /** 根目录是否为空 */
  const rootEmpty = root.trim().length === 0;
  /** 查询词是否为空 */
  const queryEmpty = query.trim().length === 0;
  /** 查询按钮是否禁用 */
  const queryDisabled = !enabled || rootEmpty || queryEmpty || loading;
  /** 刷新按钮是否禁用 */
  const refreshDisabled = loading;

  /** 执行本地查询 */
  const handleQuery = useCallback(async () => {
    if (queryDisabled) {
      return;
    }
    // 查询请求的归一化结果
    const result = await run('query', {
      root: root.trim(),
      query: query.trim(),
      policy: { enabled: settings.spotlight.enabled },
    });
    if (result.ok && isSpotlightQueryResult(result.data)) {
      setQueryResult(result.data);
    }
  }, [queryDisabled, root, query, run, settings.spotlight.enabled]);

  /** 刷新策略状态 */
  const handleRefresh = useCallback(() => {
    void run('status');
  }, [run]);

  /** 查询汇总文案 */
  const querySummary = useMemo(() => {
    if (!queryResult) {
      return '';
    }
    // 截断后缀
    const truncatedSuffix = queryResult.truncated ? ' · 结果已截断' : '';
    return `扫描 ${queryResult.scanned} · 候选 ${queryResult.considered} · 命中 ${queryResult.matched}${truncatedSuffix}`;
  }, [queryResult]);

  return (
    <div
      className="ref-settings-agent-card"
      data-testid="settings-phase7-spotlight-card"
      aria-busy={loading}
    >
      <div className="ref-settings-agent-card-title">Spotlight 搜索</div>
      <p className="ref-settings-agent-card-desc">
        在本地工作区执行文件名/路径排序查询，不上传内容、不调用模型。
      </p>

      {!enabled ? (
        <p className="ref-settings-field-hint">Spotlight 未启用，请先在设置中开启。</p>
      ) : null}

      {statusView ? (
        <p className="ref-settings-field-hint">
          {`策略：${statusView.enabled ? '已启用' : '未启用'} · ${
            statusView.localOnly ? '仅本地' : '允许远程'
          } · 候选上限 ${statusView.maxCandidates} · 返回上限 ${statusView.maxTopN}`}
        </p>
      ) : null}

      <label className="ref-settings-field" htmlFor="phase7-spotlight-root">
        <span className="ref-settings-git-label">工作区根目录</span>
        <input
          id="phase7-spotlight-root"
          className="ref-settings-a-input-full"
          aria-label="工作区根目录"
          value={root}
          onChange={(event) => setRoot(event.target.value)}
        />
      </label>

      <label className="ref-settings-field" htmlFor="phase7-spotlight-query">
        <span className="ref-settings-git-label">查询词</span>
        <input
          id="phase7-spotlight-query"
          className="ref-settings-a-input-full"
          aria-label="查询词"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <div className="ref-settings-field-row">
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={queryDisabled}
          onClick={() => void handleQuery()}
        >
          {loading ? '查询中...' : '查询'}
        </button>
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={refreshDisabled}
          onClick={handleRefresh}
        >
          刷新状态
        </button>
      </div>

      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          {`查询失败：${error.error}`}
        </div>
      ) : null}

      {querySummary ? <p className="ref-settings-field-hint">{querySummary}</p> : null}

      {queryResult?.intent ? (
        <p className="ref-settings-field-hint">
          {`意图：${spotlightIntentLabel(queryResult.intent.label)} · 词项 ${queryResult.intent.tokens.length}`}
        </p>
      ) : null}

      {queryResult && queryResult.items.length === 0 ? (
        <p className="ref-settings-field-hint" role="status">
          没有匹配结果
        </p>
      ) : null}

      {queryResult?.items.map((item) => (
        <div key={buildItemKey(item)} className="ref-settings-spotlight-item">
          <div className="ref-settings-field-row">
            <span
              className="ref-settings-git-label ref-settings-spotlight-path"
              title={item.candidate.path}
            >
              {item.candidate.path}
            </span>
            <span className="ref-settings-field-hint ref-settings-spotlight-score">
              {item.candidate.name ? `${item.candidate.name} · ` : ''}
              {`${item.score.total} · ${item.score.matchKind}`}
            </span>
          </div>
          {item.passage ? (
            <div className="ref-settings-spotlight-passage">
              <div className="ref-settings-spotlight-passage-meta">
                {`第 ${item.passage.startLine}-${item.passage.endLine} 行 · 命中 ${item.passage.hitLines.length} 行${
                  item.passage.clipped ? ' · 已裁剪' : ''
                }`}
              </div>
              <pre className="ref-settings-spotlight-passage-text">{item.passage.text}</pre>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
