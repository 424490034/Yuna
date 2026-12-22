import { useCallback, useEffect, useState } from 'react';
import { api, refreshLists, useStore } from '../store';
import { t } from '../i18n';
import type { Chat, TeamTaskView } from '../types';
import { Icon } from '../icons';

/** 群设置里的团队协作开关与共享工作区 */
export function TeamSettings({ chat, onErr }: { chat: Chat; onErr: (msg: string) => void }) {
  const [enabled, setEnabled] = useState(() => Boolean(chat.team_enabled));
  const [workspace, setWorkspace] = useState(chat.team_workspace ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(Boolean(chat.team_enabled));
    setWorkspace(chat.team_workspace ?? '');
  }, [chat.id, chat.team_enabled, chat.team_workspace]);

  // 保存团队开关或共享工作区（单飞防重复提交）
  const save = useCallback(
    async (next: { enabled?: boolean; workspace?: string }) => {
      // 保存团队开关/工作区：请求期间禁用控件防重复提交
      if (saving) return;
      setSaving(true);
      onErr('');
      try {
        const body: Record<string, unknown> = {};
        if (next.enabled !== undefined) body.team_enabled = next.enabled;
        if (next.workspace !== undefined) body.team_workspace = next.workspace;
        const updated = await api<Chat>(`/osa/api/chats/${chat.id}`, { method: 'PATCH', body });
        setEnabled(Boolean(updated.team_enabled));
        setWorkspace(updated.team_workspace ?? '');
        await refreshLists();
      } catch (e) {
        onErr((e as Error).message);
      } finally {
        setSaving(false);
      }
    },
    [chat.id, onErr, saving],
  );

  return (
    <div className="team-settings">
      <label className="field team-toggle">
        <input
          type="checkbox"
          checked={enabled}
          disabled={saving}
          onChange={(e) => void save({ enabled: e.target.checked })}
        />
        <span>{t('团队协作（共享任务板）')}</span>
        {saving && <span className="muted small">{t('保存中…')}</span>}
      </label>
      <p className="muted small">
        {t('开启后，协调者与成员共用一块任务板（由 IDE 托管）：认领、依赖、完成与交接都有记录；成员之间的普通聊天不受影响。')}
      </p>
      <label className="field">
        {t('团队共享工作区')}
        <input
          value={workspace}
          disabled={saving}
          placeholder={t('开启团队时默认取协调者当前工作区')}
          onChange={(e) => setWorkspace(e.target.value)}
          onBlur={() => workspace !== (chat.team_workspace ?? '') && void save({ workspace })}
        />
      </label>
      <p className="muted small">
        {t('开启后将授权所有群成员在该目录下协作；成员私聊与其他群的工作区不受影响。')}
      </p>
    </div>
  );
}

/** 读任务板快照：仅当 IDE 主进程提供 sa-team IPC 时可用 */
function teamApiAvailable(): boolean {
  const w = window as unknown as { yuna?: { saTeam?: unknown } };
  return Boolean(w.yuna?.saTeam);
}

/** 群任务板：读取本群（teamId=sa-group:<id>）Team Core 任务 */
export function TeamTaskPanel({ chatId }: { chatId: number }) {
  const [tasks, setTasks] = useState<TeamTaskView[]>([]);
  const [err, setErr] = useState('');
  const bots = useStore((s) => s.bots);
  // 拉取本群 Team Core 任务板（只读）
  const load = useCallback(async () => {
    const w = window as unknown as {
      yuna?: { saTeam?: { list: (teamId: string) => Promise<{ ok: boolean; tasks?: TeamTaskView[]; error?: string }> } };
    };
    if (!w.yuna?.saTeam) {
      setErr(t('团队任务板由 IDE 托管：请从 IDE 中打开群任务板，或在 IDE 运行时查看。'));
      return;
    }
    const r = await w.yuna.saTeam.list(`sa-group:${chatId}`);
    if (r.ok) setTasks(r.tasks ?? []);
    else setErr(r.error ?? t('读取任务板失败'));
  }, [chatId]);
  useEffect(() => {
    void load();
  }, [load]);
  // 把 owner 名翻译成可读的成员称呼
  const nameOf = (owner: string) => {
    const m = owner.match(/^member-(\d+)$/);
    if (m) return `成员 ${m[1]}`;
    if (owner === 'lead') return t('协调者');
    const b = bots.find((x) => String(x.id) === owner);
    return b?.name ?? owner;
  };
  return (
    <div className="team-tasks">
      {err && <div className="muted small">{err}</div>}
      {!err && tasks.length === 0 && <div className="muted small">{t('团队任务板还是空的')}</div>}
      {tasks.map((tk) => (
        <div key={tk.id} className="mini-task team-task-row">
          <Icon name="list" size={14} className="lead" />
          <span className={`team-task-status s-${tk.status}`}>{tk.status}</span>
          <span className="team-task-title">{tk.title}</span>
          {tk.owner && <span className="muted small">@{nameOf(tk.owner)}</span>}
        </div>
      ))}
      {teamApiAvailable() && (
        <button className="ghost-btn" disabled={false} onClick={() => void load()} title={t('刷新')} aria-label={t('刷新')}>
          <Icon name="refresh" size={14} />
        </button>
      )}
    </div>
  );
}
