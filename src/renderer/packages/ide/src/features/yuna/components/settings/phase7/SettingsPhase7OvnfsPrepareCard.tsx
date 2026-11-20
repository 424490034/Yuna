/**
 * SettingsPhase7OvnfsPrepareCard — 七期 OVNFS 准备任务卡片。
 *
 * 通过七期运行时手动为指定任务准备隔离工作区，并展示失败原因与结果。
 */

import { useCallback, useMemo, useState } from 'react';
import { usePhase7Runtime } from '../../../../../../../../src/hooks/usePhase7Runtime';

/** 访问模式 */
type PrepareAccessMode = 'read' | 'write';

/** 准备结果（结构由后端决定，直接以 JSON 展示） */
interface OvnfsPrepareResult {
  [key: string]: unknown;
}

/** 默认单文件上限（5 MiB） */
const DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/** Windows 盘符绝对路径 */
const WINDOWS_ABSOLUTE_PATH = /^[a-zA-Z]:[\\/]/;

/** UNC 绝对路径 */
const UNC_ABSOLUTE_PATH = /^\\\\/;

/** 判断文本是否为绝对路径 */
function isAbsolutePath(value: string): boolean {
  return value.startsWith('/') || WINDOWS_ABSOLUTE_PATH.test(value) || UNC_ABSOLUTE_PATH.test(value);
}

/** 解析允许根目录，文本为空时回退主根 */
function parseAllowedRoots(text: string, mainRoot: string): string[] {
  /** 逐行去除空白后的根目录 */
  const roots = text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  return roots.length > 0 ? roots : [mainRoot];
}

/** 文本字段属性：标识、标签、值、类型与变更回调 */
interface PrepareFieldProps {
  id: string;
  label: string;
  value: string;
  type?: 'text' | 'number';
  onChange: (value: string) => void;
}

/** 渲染单行输入字段 */
function PrepareField({ id, label, value, type = 'text', onChange }: PrepareFieldProps) {
  return (
    <div className="ref-settings-field">
      <label className="ref-settings-git-label" htmlFor={id}>{label}</label>
      <input id={id} className="ref-settings-a-input-full" aria-label={label} type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

/** 开关属性：标签、开启状态与变更回调 */
interface PrepareToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** 渲染开关控件 */
function PrepareToggle({ label, checked, onChange }: PrepareToggleProps) {
  return (
    <div className="ref-settings-field ref-settings-field--toggle">
      <span>{label}</span>
      <button type="button" className={`ref-settings-toggle ${checked ? 'is-on' : ''}`} role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)}>
        <span className="ref-settings-toggle-knob" />
      </button>
    </div>
  );
}

/** 七期 OVNFS 准备任务卡片 */
export function SettingsPhase7OvnfsPrepareCard() {
  /** 任务标识 */
  const [taskId, setTaskId] = useState('');
  /** 主工作区根目录 */
  const [mainRoot, setMainRoot] = useState('');
  /** 允许根目录文本，每行一个 */
  const [allowedRootsText, setAllowedRootsText] = useState('');
  /** 访问模式 */
  const [accessMode, setAccessMode] = useState<PrepareAccessMode>('read');
  /** 单文件上限字节数 */
  const [maxFileSizeBytes, setMaxFileSizeBytes] = useState(DEFAULT_MAX_FILE_SIZE_BYTES);
  /** 是否启用 OVNFS */
  const [enabled, setEnabled] = useState(false);
  /** OVNFS 是否可用 */
  const [ovnfsAvailable, setOvnfsAvailable] = useState(true);
  /** Worktree 是否可用 */
  const [worktreeAvailable, setWorktreeAvailable] = useState(true);
  /** 准备请求进行中标记 */
  const [submitting, setSubmitting] = useState(false);
  /** 准备成功标记 */
  const [succeeded, setSucceeded] = useState(false);
  /** 最近一次准备结果 */
  const [result, setResult] = useState<OvnfsPrepareResult | null>(null);
  /** 七期 OVNFS 运行时，手动触发不自动请求 */
  const { error, loading, run } = usePhase7Runtime<OvnfsPrepareResult>({ domain: 'ovnfs' });

  /** 去除首尾空白后的任务标识 */
  const trimmedTaskId = useMemo(() => taskId.trim(), [taskId]);
  /** 去除首尾空白后的主根目录 */
  const trimmedMainRoot = useMemo(() => mainRoot.trim(), [mainRoot]);
  /** 主根目录是否为绝对路径 */
  const mainRootAbsolute = useMemo(() => isAbsolutePath(trimmedMainRoot), [trimmedMainRoot]);
  /** 是否正在请求 */
  const busy = submitting || loading;
  /** 准备按钮是否禁用 */
  const prepareDisabled = busy || trimmedTaskId.length === 0 || !mainRootAbsolute;

  /** 重置表单与展示状态 */
  const handleReset = useCallback(() => {
    setTaskId('');
    setMainRoot('');
    setAllowedRootsText('');
    setAccessMode('read');
    setMaxFileSizeBytes(DEFAULT_MAX_FILE_SIZE_BYTES);
    setEnabled(false);
    setOvnfsAvailable(true);
    setWorktreeAvailable(true);
    setSucceeded(false);
    setResult(null);
  }, []);

  /** 更新单文件上限，非法输入按 0 处理 */
  const handleMaxFileSizeChange = useCallback((value: string) => {
    /** 解析后的数值 */
    const parsed = Number(value);
    setMaxFileSizeBytes(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
  }, []);

  /** 执行任务工作区准备 */
  const handlePrepare = useCallback(async () => {
    if (prepareDisabled) {
      return;
    }
    setSubmitting(true);
    setSucceeded(false);
    setResult(null);
    try {
      /** 准备请求结果 */
      const response = await run('prepare', {
        taskId: trimmedTaskId,
        mainRoot: trimmedMainRoot,
        policy: {
          enabled,
          allowedRoots: parseAllowedRoots(allowedRootsText, trimmedMainRoot),
          accessMode,
          maxFileSizeBytes,
          allowNetwork: false,
        },
        ovnfsAvailable,
        worktreeAvailable,
      });
      if (!response.ok) {
        return;
      }
      setResult(response.data);
      setSucceeded(true);
    } finally {
      setSubmitting(false);
    }
  }, [
    prepareDisabled,
    run,
    trimmedTaskId,
    trimmedMainRoot,
    enabled,
    allowedRootsText,
    accessMode,
    maxFileSizeBytes,
    ovnfsAvailable,
    worktreeAvailable,
  ]);

  /** 结果 JSON 文本 */
  const resultJson = useMemo(() => (result ? JSON.stringify(result, null, 2) : ''), [result]);

  return (
    <div className="ref-settings-agent-card" data-testid="settings-phase7-ovnfs-prepare-card">
      <div className="ref-settings-agent-card-title">OVNFS 准备任务</div>
      <p className="ref-settings-agent-card-desc">为指定任务准备隔离工作区，默认使用 worktree；启用 OVNFS 时按可用性选择后端。</p>

      <PrepareField id="phase7-ovnfs-prepare-task" label="任务 ID" value={taskId} onChange={setTaskId} />
      <PrepareField id="phase7-ovnfs-prepare-root" label="主工作区根目录" value={mainRoot} onChange={setMainRoot} />

      <div className="ref-settings-field">
        <label className="ref-settings-git-label" htmlFor="phase7-ovnfs-prepare-roots">允许根目录（每行一个）</label>
        <textarea id="phase7-ovnfs-prepare-roots" aria-label="允许根目录（每行一个）" rows={3} value={allowedRootsText} onChange={(event) => setAllowedRootsText(event.target.value)} />
      </div>

      <div className="ref-settings-field">
        <label className="ref-settings-git-label" htmlFor="phase7-ovnfs-prepare-mode">访问模式</label>
        <select id="phase7-ovnfs-prepare-mode" className="ref-settings-native-select" aria-label="访问模式" value={accessMode} onChange={(event) => setAccessMode(event.target.value as PrepareAccessMode)}>
          <option value="read">read</option>
          <option value="write">write</option>
        </select>
      </div>

      <PrepareField id="phase7-ovnfs-prepare-max-size" label="单文件上限" value={String(maxFileSizeBytes)} type="number" onChange={handleMaxFileSizeChange} />

      <PrepareToggle label="启用 OVNFS" checked={enabled} onChange={setEnabled} />
      <PrepareToggle label="OVNFS 可用" checked={ovnfsAvailable} onChange={setOvnfsAvailable} />
      <PrepareToggle label="Worktree 可用" checked={worktreeAvailable} onChange={setWorktreeAvailable} />

      <div className="ref-settings-field-row">
        <button type="button" className="ref-settings-agent-new-btn" disabled={prepareDisabled} onClick={() => void handlePrepare()}>准备任务</button>
        <button type="button" className="ref-settings-agent-new-btn" disabled={busy} onClick={handleReset}>重置</button>
      </div>

      {busy ? <p className="ref-settings-field-hint" role="status">准备中...</p> : null}
      {succeeded && !busy ? (
        <div className="ref-settings-plugins-inline-notice" role="status">任务工作区已准备</div>
      ) : null}
      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">{`准备失败：${error.error}`}</div>
      ) : null}
      {resultJson ? <pre className="ref-agent-structured-value">{resultJson}</pre> : null}
    </div>
  );
}
