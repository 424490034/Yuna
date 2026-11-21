/**
 * WebKit 宿主状态卡片：只读探测本机 WebKit/ABKit 可执行文件与版本。
 */

import { useCallback, useMemo } from 'react';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** WebKit 宿主探测响应 */
interface WebkitStatusResponse {
  /** 能力域标识 */
  domain: string;
  /** 宿主是否可用 */
  available: boolean;
  /** 可执行文件绝对路径 */
  executablePath?: string;
  /** 实测版本 */
  version?: string;
  /** 安装目录 */
  installDir?: string;
  /** 版本记录文件 */
  versionFile?: string;
  /** 记录版本 */
  recordedVersion?: string;
  /** 记录版本是否与实测版本不一致 */
  stale: boolean;
  /** 失败原因标识 */
  failure?: string;
  /** 失败详情 */
  detail?: string;
}

/** WebKit 宿主状态卡片 */
export function SettingsPhase7WebkitCard() {
  /** 七期 WebKit 状态查询 */
  const { data, error, loading, refresh } = usePhase7Runtime<WebkitStatusResponse>({
    domain: 'webkit',
    action: 'status',
    auto: true,
    payload: { versionTimeoutMs: 3000 },
  });

  /** 触发状态刷新 */
  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);

  /** 可用状态文案 */
  const availableText = useMemo(() => (data?.available ? '是' : '否'), [data?.available]);

  /** 失败原因文案 */
  const failureText = useMemo(() => {
    /** 失败标识与详情 */
    const parts = [data?.failure, data?.detail].filter(
      (part): part is string => typeof part === 'string' && part.length > 0,
    );
    return parts.join('：');
  }, [data?.failure, data?.detail]);

  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-title">WebKit 宿主</div>
      <p className="ref-settings-agent-card-desc">
        检测本机 WebKit/ABKit 可执行文件与版本，只读探测，不执行安装。
      </p>

      {loading ? (
        <p className="ref-settings-field-hint" role="status">
          检测中...
        </p>
      ) : null}

      {!loading && error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          失败原因：{error.error}
        </div>
      ) : null}

      {!loading && !error && data ? (
        <>
          <div className="ref-settings-field-row">
            <span className="ref-settings-git-label">可用</span>
            <span className="ref-settings-field-hint">{availableText}</span>
          </div>
          <div className="ref-settings-field-row">
            <span className="ref-settings-git-label">版本</span>
            <span className="ref-settings-field-hint">{data.version ?? '—'}</span>
          </div>
          <div className="ref-settings-field-row">
            <span className="ref-settings-git-label">可执行文件</span>
            <span className="ref-settings-field-hint">{data.executablePath ?? '—'}</span>
          </div>
          <div className="ref-settings-field-row">
            <span className="ref-settings-git-label">安装目录</span>
            <span className="ref-settings-field-hint">{data.installDir ?? '—'}</span>
          </div>
          <div className="ref-settings-field-row">
            <span className="ref-settings-git-label">版本记录</span>
            <span className="ref-settings-field-hint">{data.recordedVersion ?? '—'}</span>
          </div>
          {data.stale ? <p className="ref-settings-field-hint">版本记录已过期</p> : null}
          {failureText ? (
            <div className="ref-settings-field-row">
              <span className="ref-settings-git-label">失败原因</span>
              <span className="ref-settings-field-hint">{failureText}</span>
            </div>
          ) : null}
          {!data.available ? (
            <p className="ref-settings-field-hint">未检测到可用的 WebKit 宿主。</p>
          ) : null}
        </>
      ) : null}

      <button
        type="button"
        className="ref-settings-agent-new-btn"
        disabled={loading}
        onClick={handleRefresh}
      >
        {loading ? '检测中...' : '刷新状态'}
      </button>
    </div>
  );
}
