/**
 * TeamBoardStrip — IDE 团队模式 v2 的任务板条（只在有任务时显示）。
 * 数据来自 Team Core 快照（chatRpc team:board），任务变化后由 refreshKey 触发重取。
 */
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { fetchTeamBoard, type TeamBoardSnapshotView } from '../../apis/teamBoardApi';

/** 入参 */
interface Props {
  /** 当前线程 id */
  threadId: string;
  /** 变化时触发重取（如消息数） */
  refreshKey?: number;
}

/** 团队任务板条 */
export const TeamBoardStrip = memo(function TeamBoardStrip({ threadId, refreshKey = 0 }: Props) {
  /** 任务板快照（null = 未开团 / 无任务） */
  const [snapshot, setSnapshot] = useState<TeamBoardSnapshotView | null>(null);

  /** 拉取任务板（失败静默，不阻断聊天） */
  const load = useCallback(async (): Promise<void> => {
    try {
      const r = await fetchTeamBoard(threadId);
      if (r.ok) setSnapshot(r.snapshot ?? null);
    } catch {
      /* 任务板读取失败不影响对话 */
    }
  }, [threadId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  /** 任务统计（按状态） */
  const counts = useMemo(() => {
    const tasks = snapshot?.tasks ?? [];
    return {
      pending: tasks.filter((t) => t.status === 'pending').length,
      doing: tasks.filter((t) => t.status === 'in_progress').length,
      done: tasks.filter((t) => t.status === 'completed').length,
    };
  }, [snapshot]);

  const tasks = snapshot?.tasks ?? [];
  if (tasks.length === 0) return null;

  return (
    <div className="ref-team-board-strip" aria-label="团队任务板">
      <div className="ref-team-board-title">
        团队任务板 · 待认领 {counts.pending} · 进行中 {counts.doing} · 已完成 {counts.done}
      </div>
      <div className="ref-team-board-list">
        {tasks.map((task) => (
          <span
            key={task.id}
            className={`ref-team-board-item is-${task.status}`}
            title={`${task.id} · revision ${task.revision}`}
          >
            {task.title}
            {task.ownerName ? ` @${task.ownerName}` : ''}
          </span>
        ))}
      </div>
    </div>
  );
});
