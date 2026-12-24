import { useCallback, useEffect, useState } from 'react';
import { api, refreshLists } from '../store';
import { t } from '../i18n';
import type { Chat } from '../types';

/** 群设置里的团队协作开关与共享工作区 */
export function TeamSettings({ chat, onErr }: { chat: Chat; onErr: (msg: string) => void }) {
  const [enabled, setEnabled] = useState(() => Boolean(chat.team_enabled));
  const [workspace, setWorkspace] = useState(chat.team_workspace ?? '');
  // 群审批策略：每次询问（默认）/ 总是执行 / 总是拒绝
  const [approvalMode, setApprovalMode] = useState(() => (chat as Chat & { team_approval_mode?: string }).team_approval_mode || 'ask');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(Boolean(chat.team_enabled));
    setWorkspace(chat.team_workspace ?? '');
    setApprovalMode((chat as Chat & { team_approval_mode?: string }).team_approval_mode || 'ask');
  }, [chat.id, chat.team_enabled, chat.team_workspace]);

  // 保存团队开关或共享工作区（单飞防重复提交）
  const save = useCallback(
    async (next: { enabled?: boolean; workspace?: string; approvalMode?: string }) => {
      // 保存团队开关/工作区：请求期间禁用控件防重复提交
      if (saving) return;
      setSaving(true);
      onErr('');
      try {
        const body: Record<string, unknown> = {};
        if (next.enabled !== undefined) body.team_enabled = next.enabled;
        if (next.workspace !== undefined) body.team_workspace = next.workspace;
        if (next.approvalMode !== undefined) body.team_approval_mode = next.approvalMode;
        const updated = await api<Chat>(`/osa/api/chats/${chat.id}`, { method: 'PATCH', body });
        setEnabled(Boolean(updated.team_enabled));
        setWorkspace(updated.team_workspace ?? '');
        setApprovalMode((updated as Chat & { team_approval_mode?: string }).team_approval_mode || 'ask');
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
      {enabled && (
        <label className="field">
          {t('任务审批')}
          <select
            value={approvalMode}
            disabled={saving}
            onChange={(e) => void save({ approvalMode: e.target.value })}
          >
            <option value="ask">{t('每次询问（群内可回复「允许/拒绝 #编号」）')}</option>
            <option value="always">{t('总是执行（需要确认的操作自动放行）')}</option>
            <option value="never">{t('总是拒绝（需要确认的操作自动拒绝）')}</option>
          </select>
        </label>
      )}
      <p className="muted small">
        {t('开启后将授权所有群成员在该目录下协作；成员私聊与其他群的工作区不受影响。')}
      </p>
    </div>
  );
}
