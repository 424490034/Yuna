/**
 * OVNFS 工作区卡片：展示隔离后端状态与任务注册表，支持单任务释放与全量清理。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePhase7Runtime } from '../../../hooks/usePhase7Runtime';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { canUseOverlayConfirm } from './phase7OverlayConfirm';

/** OVNFS 任务摘要 */
interface OvnfsTaskSummary {
  taskId: string;
  backend: string;
  workspaceRoot: string;
  status: string;
  owner: { id: string; label?: string };
  createdAt: number;
}

/** OVNFS 后端状态响应 */
interface OvnfsStatusResponse {
  ok: boolean;
  backend: string;
  reason: string;
  fallback: boolean;
  message: string;
  ovnfsEnabled: boolean;
  maxOvnfsTasks: number;
  activeTasks: number;
  releasedTasks: number;
  worktreeTasks: number;
  ovnfsTasks: number;
}

/** OVNFS 任务注册表响应 */
interface OvnfsRegistryResponse {
  active: OvnfsTaskSummary[];
  released: OvnfsTaskSummary[];
}

/** 七期 OVNFS 运行时载荷 */
type OvnfsRuntimePayload = OvnfsStatusResponse | OvnfsRegistryResponse;

/** 判断是否为后端状态响应 */
function isStatusPayload(value: OvnfsRuntimePayload): value is OvnfsStatusResponse {
  return 'backend' in value;
}

/** 判断是否为任务注册表响应 */
function isRegistryPayload(value: OvnfsRuntimePayload): value is OvnfsRegistryResponse {
  return 'active' in value && 'released' in value;
}

/** OVNFS 工作区卡片 */
export function SettingsPhase7OvnfsCard() {
  /** 七期 OVNFS 运行时状态 */
  const { data, error, loading, run } = usePhase7Runtime<OvnfsRuntimePayload>({
    domain: 'ovnfs',
    action: 'status',
    auto: true,
  });
  /** 后端状态快照 */
  const [status, setStatus] = useState<OvnfsStatusResponse | null>(null);
  /** 任务注册表快照 */
  const [tasks, setTasks] = useState<OvnfsRegistryResponse | null>(null);
  /** 等待二次确认释放的任务标识 */
  const [pendingReleaseId, setPendingReleaseId] = useState<string | null>(null);
  /** 清理全部是否等待二次确认 */
  const [cleanupPending, setCleanupPending] = useState(false);
  /** 动作进行中标记，串行请求间隙保持禁用 */
  const [busy, setBusy] = useState(false);
  /** 动作成功提示 */
  const [notice, setNotice] = useState('');
  /** 是否已经触发过任务列表读取 */
  const listRequested = useRef(false);
  /** 运行函数引用，避免 effect 依赖回调函数 */
  const runRef = useRef(run);
  runRef.current = run;

  /** 分发状态响应与注册表响应，首次状态成功后自动读取任务列表 */
  useEffect(() => {
    if (!data) return;
    if (isStatusPayload(data)) {
      setStatus(data);
      if (!listRequested.current) {
        listRequested.current = true;
        void runRef.current('list', { includeReleased: true });
      }
      return;
    }
    if (isRegistryPayload(data)) setTasks(data);
  }, [data]);

  /** 先读取状态再读取任务列表 */
  const loadAll = useCallback(async () => {
    await run('status', {});
    await run('list', { includeReleased: true });
  }, [run]);

  /** 刷新后端状态与任务列表 */
  const handleRefresh = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await loadAll();
    } finally {
      setBusy(false);
    }
  }, [busy, loadAll]);

  /** 确认释放单个任务并刷新 */
  const handleConfirmRelease = useCallback(
    async (taskId: string) => {
      setPendingReleaseId(null);
      setBusy(true);
      setNotice('');
      try {
        const result = await run('release', { taskId, success: true });
        if (!result.ok) return;
        await loadAll();
        setNotice('释放成功，列表已刷新');
      } finally {
        setBusy(false);
      }
    },
    [loadAll, run],
  );

  /** 进入单任务释放确认：优先统一确认框，缺挂载根时回退内联二次确认 */
  const handleRequestRelease = useCallback(
    (taskId: string) => {
      setCleanupPending(false);
      setNotice('');
      if (canUseOverlayConfirm()) {
        settingsOverlayConfirm({
          title: '确认释放该任务？',
          content: taskId,
          okText: '释放',
          cancelText: '取消',
          danger: true,
          onOk: () => handleConfirmRelease(taskId),
        });
        return;
      }
      setPendingReleaseId(taskId);
    },
    [handleConfirmRelease],
  );

  /** 取消单任务释放确认 */
  const handleCancelRelease = useCallback(() => setPendingReleaseId(null), []);

  /** 确认清理全部任务并刷新 */
  const handleConfirmCleanup = useCallback(async () => {
    setCleanupPending(false);
    setBusy(true);
    setNotice('');
    try {
      const result = await run('cleanupAll', { success: true });
      if (!result.ok) return;
      await loadAll();
      setNotice('清理完成，列表已刷新');
    } finally {
      setBusy(false);
    }
  }, [loadAll, run]);

  /** 进入清理全部确认：优先统一确认框，缺挂载根时回退内联二次确认 */
  const handleRequestCleanup = useCallback(() => {
    setPendingReleaseId(null);
    setNotice('');
    if (canUseOverlayConfirm()) {
      settingsOverlayConfirm({
        title: '确认清理全部任务？',
        okText: '清理',
        cancelText: '取消',
        danger: true,
        onOk: handleConfirmCleanup,
      });
      return;
    }
    setCleanupPending(true);
  }, [handleConfirmCleanup]);

  /** 取消清理全部确认 */
  const handleCancelCleanup = useCallback(() => setCleanupPending(false), []);

  /** 动作是否禁用 */
  const actionsDisabled = loading || busy;
  /** 活跃任务列表 */
  const activeTasks = useMemo(() => tasks?.active ?? [], [tasks]);
  /** 已释放任务列表 */
  const releasedTasks = useMemo(() => tasks?.released ?? [], [tasks]);

  return (
    <div className="ref-settings-agent-card">
      <div className="ref-settings-agent-card-title">OVNFS 工作区</div>
      <p className="ref-settings-agent-card-desc">
        查看隔离后端状态、活动任务与已释放任务，可释放单个任务或清理全部。
      </p>

      <div className="ref-settings-field-row">
        <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={() => void handleRefresh()}>刷新</button>
        {cleanupPending ? (
          <>
            <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={() => void handleConfirmCleanup()}>确认清理</button>
            <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={handleCancelCleanup}>取消</button>
          </>
        ) : (
          <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={handleRequestCleanup}>清理全部</button>
        )}
      </div>

      {loading || busy ? <p className="ref-settings-field-hint" role="status">读取中...</p> : null}
      {error ? <div className="ref-settings-plugins-inline-error" role="alert">{`读取失败：${error.error}`}</div> : null}
      {notice ? <div className="ref-settings-plugins-inline-notice" role="status">{notice}</div> : null}

      {status ? (
        <>
          <p className="ref-settings-field-hint">{`后端：${status.backend} · 原因：${status.reason}`}</p>
          <p className="ref-settings-field-hint">
            {`可用 ${status.ok ? '是' : '否'} · OVNFS ${status.ovnfsEnabled ? '已启用' : '未启用'} · 回退 ${status.fallback ? '是' : '否'}`}
          </p>
          <p className="ref-settings-field-hint">
            {`活跃 ${status.activeTasks} · 已释放 ${status.releasedTasks} · 工作树 ${status.worktreeTasks} · OVNFS ${status.ovnfsTasks} · 上限 ${status.maxOvnfsTasks}`}
          </p>
          <p className="ref-settings-field-hint">{status.message}</p>
        </>
      ) : null}

      {tasks && activeTasks.length === 0 ? (
        <p className="ref-settings-field-hint" role="status">暂无活动任务</p>
      ) : null}

      {activeTasks.map((task) => {
        /** 该任务是否等待释放确认 */
        const pending = pendingReleaseId === task.taskId;
        return (
          <div key={task.taskId}>
            <span className="ref-settings-git-label">{task.taskId}</span>
            <p className="ref-settings-field-hint">
              {`后端：${task.backend} · 状态：${task.status} · 所有者：${task.owner.id} · 工作区：${task.workspaceRoot} · 创建：${new Date(task.createdAt).toLocaleString()}`}
            </p>
            {pending ? (
              <>
                <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={() => void handleConfirmRelease(task.taskId)}>确认释放</button>
                <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={handleCancelRelease}>取消</button>
              </>
            ) : (
              <button type="button" className="ref-settings-agent-new-btn" disabled={actionsDisabled} onClick={() => handleRequestRelease(task.taskId)}>释放</button>
            )}
          </div>
        );
      })}

      {releasedTasks.map((task) => (
        <div key={task.taskId}>
          <span className="ref-settings-git-label">{task.taskId}</span>
          <p className="ref-settings-field-hint">
            {`后端：${task.backend} · 状态：${task.status} · 创建：${new Date(task.createdAt).toLocaleString()}`}
          </p>
        </div>
      ))}
    </div>
  );
}
