/**
 * SettingsRestrictedFoldersCard — 受限目录列表编辑器（AA4）。
 * 卡片仅展示已配置路径摘要，编辑收敛到抽屉：支持逐行增删与多行批量添加，
 * 保存时统一 trim、去空、去重后写入 AgentCustomization.restrictedFolders（空数组零行为变化）。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import { SettingsOverlayDrawer } from './SettingsOverlayShells';

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 本地行态 */
interface FolderRow {
	/** 稳定行 id */
	id: string;
	/** 路径输入半态 */
	path: string;
}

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

	/** 抽屉开关 */
	const [open, setOpen] = useState(false);
	/** 抽屉内本地行状态 */
	const [rows, setRows] = useState<FolderRow[]>([]);
	/** 批量添加输入草稿 */
	const [batchText, setBatchText] = useState('');

	/** 当前已配置目录（随设置值引用稳定） */
	const folders = useMemo(() => value.restrictedFolders ?? [], [value.restrictedFolders]);

	/** 打开抽屉并按当前值快照初始化 */
	const openEditor = useCallback(() => {
		setRows(folders.map((path, index) => ({ id: `rf-init-${index}`, path })));
		setBatchText('');
		setOpen(true);
	}, [folders]);

	/** 关闭抽屉并清空批量输入 */
	const closeEditor = useCallback(() => {
		setOpen(false);
		setBatchText('');
	}, []);

	/** 新增空行 */
	const handleAdd = useCallback(() => {
		setRows((prev) => [...prev, { id: newFolderRowId(), path: '' }]);
	}, []);

	/** 行路径变更（仅本地态） */
	const handleRowChange = useCallback((id: string, path: string) => {
		setRows((prev) => prev.map((row) => (row.id === id ? { ...row, path } : row)));
	}, []);

	/** 删除行（仅本地态，随保存统一落盘） */
	const handleRemove = useCallback((id: string) => {
		setRows((prev) => prev.filter((row) => row.id !== id));
	}, []);

	/** 批量添加：按行拆分、trim、去空、去重后追加 */
	const applyBatch = useCallback(() => {
		const parts = batchText
			.split(/\r?\n/)
			.map((part) => part.trim())
			.filter((part) => part !== '');
		if (parts.length === 0) {
			return;
		}
		setRows((prev) => {
			const existing = new Set(prev.map((row) => row.path.trim()).filter((part) => part !== ''));
			const next = [...prev];
			for (const part of parts) {
				if (!existing.has(part)) {
					existing.add(part);
					next.push({ id: newFolderRowId(), path: part });
				}
			}
			return next;
		});
		setBatchText('');
	}, [batchText]);

	/** 保存：trim、去空、去重后整表提交 */
	const handleSave = useCallback(() => {
		const paths = [...new Set(rows.map((row) => row.path.trim()).filter((path) => path !== ''))];
		onChange({ ...value, restrictedFolders: paths });
		closeEditor();
	}, [rows, value, onChange, closeEditor]);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-restricted-folders-card">
			<div className="ref-settings-agent-card-title">{t('agentSettings.restrictedFoldersTitle')}</div>
			<p className="ref-settings-agent-card-desc">{t('agentSettings.restrictedFoldersDesc')}</p>
			{folders.length === 0 ? (
				<p className="ref-settings-agent-empty ref-settings-agent-empty-block" data-testid="restricted-folders-empty">
					{t('agentSettings.restrictedFoldersEmpty')}
				</p>
			) : (
				<ul className="ref-settings-agent-list">
					{folders.map((path, index) => (
						<li key={`${path}-${index}`} className="ref-settings-agent-item">
							<div className="ref-settings-agent-item-head">
								<input
									className="ref-settings-agent-item-name"
									value={path}
									aria-label={t('agentSettings.restrictedFoldersRowLabel')}
									readOnly
								/>
							</div>
						</li>
					))}
				</ul>
			)}
			<button type="button" className="ref-settings-agent-new-btn" onClick={openEditor}>
				{t('common.edit')}
			</button>

			<SettingsOverlayDrawer
				open={open}
				title={`${t('agentSettings.restrictedFoldersTitle')} · ${t('common.edit')}`}
				width={560}
				onClose={closeEditor}
			>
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
									onChange={(event) => handleRowChange(row.id, event.target.value)}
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

				<label className="ref-settings-field ref-settings-field--compact">
					<span>{t('agentSettings.restrictedFoldersRowLabel')}</span>
					<textarea
						rows={4}
						value={batchText}
						placeholder={t('agentSettings.restrictedFoldersPlaceholder')}
						onChange={(event) => setBatchText(event.target.value)}
					/>
				</label>
				<div className="ref-settings-agent-head-actions">
					<button type="button" className="ref-settings-agent-new-btn" onClick={applyBatch}>
						{t('common.add')}
					</button>
				</div>

				<div className="ref-settings-agent-head-actions">
					<button type="button" className="ref-settings-agent-new-btn" onClick={closeEditor}>
						{t('common.cancel')}
					</button>
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
						onClick={handleSave}
					>
						{t('common.save')}
					</button>
				</div>
			</SettingsOverlayDrawer>
		</div>
	);
}
