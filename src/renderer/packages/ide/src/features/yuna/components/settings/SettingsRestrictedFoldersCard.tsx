/**
 * SettingsRestrictedFoldersCard — 受限目录列表编辑器（AA4）。
 * 增删行式路径输入；写入 AgentCustomization.restrictedFolders（项目级配置经
 * .yuna/agent.json 或设置域 agent.restrictedFolders 生效），空数组零行为变化。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 新行 id（优先 UUID，与 toolPermissionRules 同范式） */
function newFolderRowId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `rf-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 删除图标 */
function IconTrash({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 6h18M8 6V4h8v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M10 11v6M14 11v6" strokeLinecap="round" />
		</svg>
	);
}

/** 受限目录列表编辑器卡组件 */
export function SettingsRestrictedFoldersCard({ value, onChange }: Props) {
	const { t } = useI18n();

	// info 本地行状态：路径输入过程不落盘（避免半输路径触发审批误判），blur 提交
	const [rows, setRows] = useState<Array<{ id: string; path: string }>>(() =>
		(value.restrictedFolders ?? []).map((p: string, i: number) => ({ id: `rf-init-${i}`, path: p })),
	);

	/** 当前目录列表（去空 trim） */
	const folders = useMemo(
		() => rows.map((r) => r.path.trim()).filter((p) => p !== ''),
		[rows],
	);

	/** 提交当前列表到配置（空数组 = 不改变现状） */
	const commit = useCallback(
		(next: Array<{ id: string; path: string }>) => {
			const paths = next.map((r) => r.path.trim()).filter((p) => p !== '');
			onChange({ ...value, restrictedFolders: paths });
		},
		[value, onChange],
	);

	/** 新增一行 */
	const handleAdd = useCallback(() => {
		setRows((prev) => {
			const next = [...prev, { id: newFolderRowId(), path: '' }];
			return next;
		});
	}, []);

	/** 行路径变更（仅本地态） */
	const handleRowChange = useCallback((id: string, path: string) => {
		setRows((prev) => prev.map((r) => (r.id === id ? { ...r, path } : r)));
	}, []);

	/** 行 blur 提交整表 */
	const handleRowBlur = useCallback(() => {
		commit(rows);
	}, [commit, rows]);

	/** 删除行并提交（在事件回调内基于当前行表计算，副作用不进 setState updater） */
	const handleRemove = useCallback(
		(id: string) => {
			const next = rows.filter((r) => r.id !== id);
			setRows(next);
			commit(next);
		},
		[rows, commit],
	);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-restricted-folders-card">
			<div className="ref-settings-agent-card-title">{t('agentSettings.restrictedFoldersTitle')}</div>
			<p className="ref-settings-agent-card-desc">{t('agentSettings.restrictedFoldersDesc')}</p>
			{folders.length === 0 ? (
				<p className="ref-settings-agent-empty ref-settings-agent-empty-block" data-testid="restricted-folders-empty">
					{t('agentSettings.restrictedFoldersEmpty')}
				</p>
			) : null}
			<ul className="ref-settings-agent-list">
				{rows.map((row) => (
					<li key={row.id} className="ref-settings-agent-item" data-testid={`restricted-folder-row-${row.id}`}>
						{/* info 行容器复用工具权限规则字段排布（flex wrap，gap 8px 12px） */}
						<div className="ref-settings-tool-perm-rule-fields">
							<input
								type="text"
								className="ref-settings-restricted-folder-input"
								aria-label={t('agentSettings.restrictedFoldersRowLabel')}
								placeholder={t('agentSettings.restrictedFoldersPlaceholder')}
								value={row.path}
								onChange={(e) => handleRowChange(row.id, e.target.value)}
								onBlur={handleRowBlur}
							/>
							<button
								type="button"
								className="ref-settings-tool-perm-rule-delete"
								aria-label={t('agentSettings.restrictedFoldersRemove')}
								onClick={() => handleRemove(row.id)}
							>
								<IconTrash className="ref-settings-tool-perm-rule-delete-ico" />
							</button>
						</div>
					</li>
				))}
			</ul>
			<button type="button" className="ref-settings-agent-new-btn" onClick={handleAdd}>
				{t('agentSettings.restrictedFoldersAdd')}
			</button>
		</div>
	);
}
