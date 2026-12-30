import { useCallback, useEffect, useState } from 'react';
import { api, refreshLists } from '../store';
import { t } from '../i18n';
import { postIde } from '../ideRpc';
import { Icon } from '../icons';
import type { Chat } from '../types';

/** 群设置里的团队协作开关与共享工作区 */
export function TeamSettings({ chat, onErr }: { chat: Chat; onErr: (msg: string) => void }) {
  // 团队协作开关：保存成功后以服务端返回值为准
  const [enabled, setEnabled] = useState(() => Boolean(chat.team_enabled));
  // 群共享工作区路径：空串表示使用开启团队时的默认工作区
  const [workspace, setWorkspace] = useState(chat.team_workspace ?? '');
  // 群审批策略：每次询问（默认）/ 总是执行 / 总是拒绝
  const [approvalMode, setApprovalMode] = useState(() => chat.team_approval_mode || 'ask');
  // 保存请求进行中（期间禁用全部控件防重复提交）
  const [saving, setSaving] = useState(false);
  // 文件夹选择器打开中（期间禁用按钮防重复弹窗）
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    setEnabled(Boolean(chat.team_enabled));
    setWorkspace(chat.team_workspace ?? '');
    setApprovalMode(chat.team_approval_mode || 'ask');
  }, [chat.id, chat.team_enabled, chat.team_workspace, chat.team_approval_mode]);

  // 保存团队开关、共享工作区或审批策略（单飞防重复提交），返回是否保存成功
  const save = useCallback(
    async (next: { enabled?: boolean; workspace?: string; approvalMode?: string }): Promise<boolean> => {
      // 保存中忽略重复触发
      if (saving) return false;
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
        setApprovalMode(updated.team_approval_mode || 'ask');
        await refreshLists();
        return true;
      } catch (e) {
        onErr((e as Error).message);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [chat.id, onErr, saving],
  );

  // 通过系统文件夹选择器挑一个目录并保存为群共享工作区（取消不保存）
  const pickWorkspace = useCallback(async () => {
    // 保存或选择中忽略重复触发
    if (saving || picking) return;
    setPicking(true);
    onErr('');
    try {
      const picked = await postIde<{ ok?: boolean; canceled?: boolean; path?: string }>('/api/ide/workspace/rpc', {
        action: 'workspace:pickDirectory',
        args: [],
      });
      // 用户取消或没有拿到目录：保持原工作区不变
      if (!picked.ok || !picked.path) return;
      await save({ workspace: picked.path });
    } catch (e) {
      onErr((e as Error).message);
    } finally {
      setPicking(false);
    }
  }, [onErr, picking, save, saving]);

  // 清空群共享工作区（恢复为“开启团队时默认取协调者当前工作区”）
  const clearWorkspace = useCallback(() => {
    // 保存或选择中忽略重复触发
    if (saving || picking) return;
    void save({ workspace: '' });
  }, [picking, save, saving]);

  // 任一请求进行中就禁用全部交互控件
  const busy = saving || picking;

  return (
    <div className="team-settings">
      <label className="field team-toggle">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(e) => void save({ enabled: e.target.checked })}
        />
        <span>{t('团队协作（共享任务板）')}</span>
        {saving && <span className="muted small">{t('保存中…')}</span>}
      </label>
      <p className="muted small">
        {t('开启后，协调者与成员共用一块任务板（由 IDE 托管）：认领、依赖、完成与交接都有记录；成员之间的普通聊天不受影响。')}
      </p>
      <div className="field">
        <span>{t('团队共享工作区')}</span>
        <div className="team-workspace">
          <span
            className={`team-workspace-path${workspace ? '' : ' placeholder'}`}
            title={workspace || undefined}
            data-testid="team-workspace-path"
          >
            {workspace || t('开启团队时默认取协调者当前工作区')}
          </span>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void pickWorkspace()}
            title={t('选择共享工作区文件夹')}
            aria-label={t('选择文件夹')}
            aria-busy={picking}
          >
            <Icon name="folder" size={16} className="lead" />
            {picking ? t('选择中…') : t('选择文件夹')}
          </button>
          {workspace && (
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              onClick={clearWorkspace}
              title={t('清除共享工作区')}
              aria-label={t('清除共享工作区')}
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      </div>
      {enabled && (
        <label className="field">
          {t('任务审批')}
          <select
            value={approvalMode}
            disabled={busy}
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
