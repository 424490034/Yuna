/**
 * 七期 Tiny 模型缓存卡：只读展示本地已安装版本，支持两步确认删除。
 */

import { useCallback, useMemo, useState } from 'react';
import { usePhase7Runtime } from '../../../hooks/usePhase7Runtime';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { canUseOverlayConfirm } from './phase7OverlayConfirm';

/** Tiny 缓存条目 */
interface TinyCacheEntry {
  /** 模型标识 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 质量状态 */
  status: string;
  /** 是否可用 */
  ready: boolean;
  /** 磁盘占用字节数 */
  diskBytes: number;
  /** 完整体积字节数 */
  totalBytes: number;
  /** 不可用原因 */
  reason?: string | null;
  /** 版本目录 */
  versionDir?: string | null;
}

/** Tiny 缓存列表响应 */
interface TinyCacheResponse {
  /** 域标识 */
  domain: string;
  /** 缓存根目录 */
  cacheRoot: string;
  /** 缓存条目 */
  entries: TinyCacheEntry[];
  /** 总磁盘占用字节数 */
  totalDiskBytes: number;
  /** 已就绪数量 */
  readyCount: number;
  /** 损坏数量 */
  corruptCount: number;
}

/** 字节单位阶梯 */
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** 格式化字节数为 B/KB/MB/GB */
export function formatBytes(bytes: number): string {
  // 非有限值或负值统一按 0 处理
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (value < 1024) {
    return `${value} B`;
  }
  // 逐级折算到更大单位
  let scaled = value;
  // 当前单位下标
  let unitIndex = 0;
  while (scaled >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    scaled /= 1024;
    unitIndex += 1;
  }
  return `${scaled.toFixed(1)} ${BYTE_UNITS[unitIndex]}`;
}

/** 生成条目唯一键 */
function buildEntryKey(entry: TinyCacheEntry): string {
  return `${entry.modelKey}::${entry.version}`;
}

/** 七期 Tiny 模型缓存卡 */
export function SettingsPhase7TinyCard() {
  // 列表数据与动作状态
  const { data, error, loading, run } = usePhase7Runtime<TinyCacheResponse>({
    domain: 'tiny',
    action: 'list',
    auto: true,
  });
  // 当前等待二次确认的条目键
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  // 删除并刷新成功后展示的提示标记
  const [deleteSucceeded, setDeleteSucceeded] = useState(false);
  // 稳定条目列表，避免空响应触发重复渲染
  const entries = useMemo(() => data?.entries ?? [], [data]);

  /** 刷新缓存列表 */
  const handleRefresh = useCallback(() => {
    void run('list');
  }, [run]);

  /** 确认删除并在成功后刷新列表 */
  const handleConfirmDelete = useCallback(
    async (entry: TinyCacheEntry) => {
      setPendingKey(null);
      // 删除请求的归一化结果
      const result = await run('delete', {
        modelKey: entry.modelKey,
        version: entry.version,
      });
      if (!result.ok) {
        return;
      }
      await run('list');
      setDeleteSucceeded(true);
    },
    [run],
  );

  /** 进入删除确认：优先统一确认框，缺挂载根时回退内联二次确认 */
  const handleRequestDelete = useCallback(
    (entry: TinyCacheEntry) => {
      setDeleteSucceeded(false);
      if (canUseOverlayConfirm()) {
        settingsOverlayConfirm({
          title: '确认删除该 Tiny 模型？',
          content: `${entry.modelKey} · v${entry.version}`,
          okText: '删除',
          cancelText: '取消',
          danger: true,
          onOk: () => handleConfirmDelete(entry),
        });
        return;
      }
      setPendingKey(buildEntryKey(entry));
    },
    [handleConfirmDelete],
  );

  /** 取消删除确认 */
  const handleCancelDelete = useCallback(() => {
    setPendingKey(null);
  }, []);

  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-title">Tiny 模型</div>
      <p className="ref-settings-agent-card-desc">
        仅管理本地已安装的 Tiny 模型版本，不联网、不自动下载。
      </p>
      <button
        type="button"
        className="ref-settings-agent-new-btn"
        disabled={loading}
        onClick={handleRefresh}
      >
        刷新列表
      </button>

      {loading ? (
        <p className="ref-settings-field-hint" role="status">
          读取中...
        </p>
      ) : null}
      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          {`读取失败：${error.error}`}
        </div>
      ) : null}
      {deleteSucceeded ? (
        <div className="ref-settings-plugins-inline-notice" role="status">
          删除成功，列表已刷新
        </div>
      ) : null}

      {data ? (
        <>
          <p className="ref-settings-field-hint">{`缓存目录：${data.cacheRoot || '—'}`}</p>
          <p className="ref-settings-field-hint">
            {`已就绪 ${data.readyCount} 个 · 损坏 ${data.corruptCount} 个 · 占用 ${formatBytes(data.totalDiskBytes)}`}
          </p>
        </>
      ) : null}

      {data && entries.length === 0 ? (
        <p className="ref-settings-field-hint" role="status">
          暂无已安装的 Tiny 模型
        </p>
      ) : null}

      {entries.map((entry) => {
        // 当前条目键
        const entryKey = buildEntryKey(entry);
        // 是否处于二次确认状态
        const pending = pendingKey === entryKey;
        return (
          <div key={entryKey}>
            <span className="ref-settings-git-label">{`${entry.modelKey} · v${entry.version}`}</span>
            <p className="ref-settings-field-hint">
              {`状态：${entry.status} · 大小：${formatBytes(entry.diskBytes)}`}
            </p>
            {entry.reason ? (
              <p className="ref-settings-field-hint">{entry.reason}</p>
            ) : null}
            {pending ? (
              <>
                <button
                  type="button"
                  className="ref-settings-agent-new-btn"
                  disabled={loading}
                  onClick={() => void handleConfirmDelete(entry)}
                >
                  确认删除
                </button>
                <button
                  type="button"
                  className="ref-settings-agent-new-btn"
                  disabled={loading}
                  onClick={handleCancelDelete}
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ref-settings-agent-new-btn"
                disabled={loading}
                onClick={() => handleRequestDelete(entry)}
              >
                删除
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
