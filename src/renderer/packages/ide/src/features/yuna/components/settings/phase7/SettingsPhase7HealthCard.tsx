/**
 * 七期运行时健康卡：并行探测九个运行域，展示可用状态与失败原因。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  phase7RuntimeRequest,
  type Phase7RuntimeDomain,
} from '../../../../../../../../src/services/phase7RuntimeService';

/** 固定探测顺序的九个运行域 */
const HEALTH_DOMAINS: readonly Phase7RuntimeDomain[] = [
  'eval',
  'webkit',
  'proTools',
  'downloads',
  'launch',
  'ovnfs',
  'predict',
  'tiny',
  'spotlight',
];

/** 单个运行域的健康探测结果 */
interface Phase7HealthRow {
  /** 运行域标识 */
  domain: Phase7RuntimeDomain;
  /** 是否可用 */
  ok: boolean;
  /** 失败原因（可用时为 null） */
  error: string | null;
}

/** 七期运行时健康卡 */
export function SettingsPhase7HealthCard() {
  /** 九个运行域的探测结果（未探测前为 null） */
  const [rows, setRows] = useState<Phase7HealthRow[] | null>(null);
  /** 是否正在探测 */
  const [loading, setLoading] = useState(false);
  /** 探测加载器引用，避免挂载副作用依赖可变函数 */
  const loaderRef = useRef<(() => Promise<void>) | null>(null);

  /** 并行探测九个运行域并写入结果 */
  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      /** 按固定顺序并行发起全部健康请求 */
      const results = await Promise.all(
        HEALTH_DOMAINS.map(async (domain): Promise<Phase7HealthRow> => {
          /** 单域健康探测结果 */
          const result = await phase7RuntimeRequest({ domain, action: 'health' });
          return {
            domain,
            ok: result.ok,
            error: result.ok ? null : result.error,
          };
        }),
      );
      setRows(results);
    } finally {
      setLoading(false);
    }
  }, []);

  /** 同步最新的探测加载器到引用 */
  useEffect(() => {
    loaderRef.current = loadHealth;
  }, [loadHealth]);

  /** 挂载时执行一次全量探测 */
  useEffect(() => {
    void loaderRef.current?.();
  }, []);

  /** 可用域数量 */
  const okCount = useMemo(() => (rows ? rows.filter((row) => row.ok).length : 0), [rows]);
  /** 运行域总数 */
  const total = HEALTH_DOMAINS.length;
  /** 汇总文案 */
  const summary = useMemo(() => `可用 ${okCount} / ${total}`, [okCount, total]);

  return (
    <div className="ref-settings-agent-card" data-testid="settings-phase7-health-card">
      <div className="ref-settings-agent-card-title">运行时健康</div>
      <p className="ref-settings-agent-card-desc">
        并行探测九个七期运行域，展示可用状态与失败原因。
      </p>

      <div className="ref-settings-field-row">
        <button
          type="button"
          className="ref-settings-agent-new-btn"
          disabled={loading}
          onClick={() => void loadHealth()}
        >
          {loading ? '探测中...' : '重新探测'}
        </button>
        {rows ? <span className="ref-settings-field-hint">{summary}</span> : null}
      </div>

      {rows
        ? rows.map((row) => (
            <div
              key={row.domain}
              className="ref-settings-field-row"
              data-testid={`phase7-health-row-${row.domain}`}
            >
              <span className="ref-settings-git-label">{row.domain}</span>
              <span className="ref-settings-field-hint">{row.ok ? '可用' : '失败'}</span>
              {row.error ? (
                <span className="ref-settings-plugins-inline-error" role="alert">
                  {row.error}
                </span>
              ) : null}
            </div>
          ))
        : null}
    </div>
  );
}
